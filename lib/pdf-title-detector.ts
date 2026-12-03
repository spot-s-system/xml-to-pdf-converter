/**
 * 同梱PDFの本文（1ページ目の冒頭）から帳票名を読み取り、固定ファイル名を決める。
 *
 * 背景:
 *   spot-s-admin の e-Gov申請一覧から公文書をDL（一括DL /「リネームアプリを使ってDL」）
 *   すると、フォルダ名は到達番号だけ（OS形式の `..._公文書_[労保]名称所在地変更_...`
 *   ではない）になる。労働局から返る受付印付きの控えPDFは、XML/XSL を伴わず
 *   `{到達番号}.pdf` ＋ `<acceptNo>…</acceptNo>` だけのXMLで届くため、
 *   フォルダ名にもXMLにも帳票の手掛かりが無く、リネームされずに残っていた。
 *   そこで PDF 本文の冒頭にある帳票タイトルから判定して救済する。
 */
import path from 'path';
import { pathToFileURL } from 'url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

/** 到達番号（18桁）だけのPDFファイル名か */
export function isArrivalNumberPdfFileName(fileName: string): boolean {
  return /^\d{18}\.pdf$/i.test(fileName);
}

/**
 * 帳票タイトル → 固定ファイル名。上から順に判定する。
 * ファイル名は bulk-zip-processor の FIXED_NAME_MAP（OS形式フォルダ用）と揃える。
 */
const TITLE_RULES: Array<{ pattern: RegExp; fileName: string }> = [
  { pattern: /名称、?所在地等変更届/, fileName: '労働保険名称所在地変更届.pdf' },
  { pattern: /保険関係成立届/, fileName: '労働保険関係成立届.pdf' },
  { pattern: /概算・?確定保険料申告書/, fileName: '労働保険概算・確定保険料申告書.pdf' },
  { pattern: /概算保険料申告書/, fileName: '労働保険概算保険料申告書.pdf' },
];

/** 帳票タイトルを探す範囲（空白除去後の先頭文字数）。本文中の注記への誤マッチを避ける */
const TITLE_SEARCH_LENGTH = 400;

/** 空白（半角・全角・改行）を除去する。PDF本文は「名 称 、 所 在 地」のように字間が空く */
export function normalizePdfText(text: string): string {
  return text.replace(/[\s　]+/g, '');
}

/** 本文テキストから固定ファイル名を決める（該当なしは null） */
export function detectFixedNameFromPdfText(text: string): string | null {
  const head = normalizePdfText(text).slice(0, TITLE_SEARCH_LENGTH);
  for (const { pattern, fileName } of TITLE_RULES) {
    if (pattern.test(head)) return fileName;
  }
  return null;
}

let pdfjsWorkerConfigured = false;
function ensurePdfjsWorkerConfigured(): void {
  if (pdfjsWorkerConfigured) return;
  const workerPath = path.resolve(
    process.cwd(),
    'node_modules',
    'pdfjs-dist',
    'legacy',
    'build',
    'pdf.worker.mjs'
  );
  pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;
  pdfjsWorkerConfigured = true;
}

/** PDF 1ページ目の本文テキストを取り出す */
export async function extractFirstPageText(pdfBuffer: Buffer): Promise<string> {
  ensurePdfjsWorkerConfigured();
  const doc = await pdfjsLib.getDocument({
    data: new Uint8Array(pdfBuffer),
    // 労働局の控えPDFは定義済みCMap（UniJIS-UCS2-HW-H 等）のCIDフォントで、
    // CMap を渡さないと本文テキストが取れない
    // pdfjs は末尾 `/` 必須（Windows の `\` 区切りは不可）
    cMapUrl:
      path.resolve(process.cwd(), 'node_modules', 'pdfjs-dist', 'cmaps').replace(/\\/g, '/') + '/',
    cMapPacked: true,
    verbosity: 0,
  }).promise;
  try {
    if (doc.numPages < 1) return '';
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    return (content.items as Array<{ str?: string }>)
      .map((item) => item.str ?? '')
      .join(' ');
  } finally {
    await doc.destroy();
  }
}

/**
 * e-Gov から届いた雇用保険（ハローワーク）の公文書PDFのファイル名か。
 * `{到達番号18桁}-{連番}_{帳票名}.pdf`（例: `202611182013471913-0001_雇用保険被保険者証、資格取得等確認通知書(被保険者用).pdf`）
 * の形で、帳票名部分を返す。該当しなければ null。
 * OS から取得した公文書は `{10桁}_{帳票名}.pdf` でフォルダ名に氏名があるので対象外。
 */
export function getArrivalNumberPrefixedPdfTitle(fileName: string): string | null {
  const match = fileName.match(/^\d{18}(?:-\d+)?_(.+\.pdf)$/i);
  return match ? match[1] : null;
}

/**
 * 半角カナ（長音 `ｰ`・半角ハイフン `-` を含む）の語が空白区切りで2語以上続く部分。
 * ハローワークの通知書は漢字氏名を印字せず、被保険者氏名は「ﾐｽﾞｸﾞﾁ ﾐｷ」のような半角カナ。
 */
const HALF_KANA_NAME_PATTERN = /(?<![ｦ-ﾟ-])[ｦ-ﾟ-]+(?:[ 　]{1,3}[ｦ-ﾟ-]+)+(?![ｦ-ﾟ-])/g;

/**
 * 雇用保険の通知書PDFの本文から被保険者氏名（半角カナ）を取り出す。
 *
 * 帳票ごとに氏名の位置（生年月日の前後・被保険者番号の後など）が違うため、位置ではなく
 * 「半角カナが空白区切りで2語以上（姓＋名）」の連なりを候補とし、候補がちょうど1種類のときだけ返す。
 *   - 1文字ずつ空いた半角カナ（「ｶ ﾌ ﾞ ｼ ｷ…」＝事業所名カナ）は1文字の語を含むので候補にしない
 *   - 候補が無い（氏名欄が「****」・ローマ字氏名・事業主控など）／2種類以上 → null（リネームしない）
 * 2026-12-03 本番の雇保公文書26帳票×最大3件で確認（資格取得・喪失・育児系・高年齢で取れ、
 * 事業所単位の控えでは null になる）。
 */
export function extractKoyouInsuredNameFromPdfText(text: string): string | null {
  const candidates = new Set<string>();
  for (const match of text.matchAll(HALF_KANA_NAME_PATTERN)) {
    const words = match[0].trim().split(/[ 　]+/);
    if (words.some((word) => word.length < 2)) continue;
    if (words.every((word) => /^-+$/.test(word))) continue;
    // 通知書は長音を半角ハイフンで印字する（ﾁﾖ-）。社保の通知書名（XML 由来の ﾁﾖｰ）と揃える
    candidates.add(words.join(' ').replace(/-/g, 'ｰ'));
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}

/** 雇用保険の通知書PDFから被保険者氏名を読む（読めない・決められないときは null） */
export async function detectKoyouInsuredNameFromPdf(pdfBuffer: Buffer): Promise<string | null> {
  try {
    const text = await extractFirstPageText(pdfBuffer);
    return extractKoyouInsuredNameFromPdfText(text);
  } catch (error) {
    console.error('Failed to read PDF text for insured name detection:', error);
    return null;
  }
}

/** PDF 本文から固定ファイル名を決める（読めない・該当なしは null） */
export async function detectFixedNameFromPdf(pdfBuffer: Buffer): Promise<string | null> {
  try {
    const text = await extractFirstPageText(pdfBuffer);
    return detectFixedNameFromPdfText(text);
  } catch (error) {
    console.error('Failed to read PDF text for title detection:', error);
    return null;
  }
}

import { sanitizeFileName } from "./xml-parser";

/**
 * 通知書番号から正式な通知書名へのマッピング
 */

/**
 * 社保公文書の通知書ID → 正式名称
 *
 * 大半は `7xxxxxx` 形式だが、育児休業終了時月額変更届の改定通知は `2050001`
 * （ルートタグ N2050001）という 7 始まりでない ID を持つ。ID を数字文字列の
 * キーとして扱い、参照側は `SHAHO_NOTICE_TITLES[id]` の有無で判定する。
 *
 * 単一の真実の源として保持し、以下の3箇所で参照する:
 *   - document-names.ts (DOCUMENT_NAMES, getDocumentName)
 *   - xml-info-extractor.ts (extractNoticeTitle: ルートタグ N7xxxxx から N を剥がして lookup)
 *   - koubunsho-pdf-splitter.ts (PDF分割時のリネーム名生成)
 *
 * 通知書名のマスタはここを唯一の編集箇所にする。
 */
export const SHAHO_NOTICE_TITLES: Record<string, string> = {
  // 2050001: 育児休業終了時月額変更届の結果通知。通知書名は 7140001（月額変更）と
  // 同一だが、被保険者単位で「{被保険者名}様_{通知書名}.pdf」と命名する（日付
  // プレフィックスは付けない）。ルートタグは N2050001。
  "2050001": "健康保険・厚生年金保険被保険者標準報酬改定通知書",
  "7012001": "（社会保険）適用通知書",
  // 以下 7016001/7017001/7018001/7021001/7120003/7160001 は 2026-12-01 に本番の e-Gov 公文書を集計し、
  // 実物の XSL <title> で名前を確認して追加（それまでは表に無く「通知書」になっていた）。
  // 7016001/7017001/7018001 は会社単位（被保険者なし）の通知。
  "7016001": "任意適用事業所認可取消通知書",
  "7017001": "適用事業所所在地名称変更通知書（管轄内）",
  "7018001": "適用事業所所在地名称変更通知書（管轄外）",
  "7019001": "健康保険・厚生年金保険育児休業等取得者確認通知書",
  "7020001": "健康保険・厚生年金保険育児休業等取得者終了確認通知書",
  // 7021001: 1人1ファイル。氏名タグが <被保険者の氏名_漢字>（xml-info-extractor で対応）
  "7021001": "健康保険・厚生年金保険産前産後休業取得者確認通知書",
  "7027001": "厚生年金保険養育期間標準報酬月額特例申出受理通知書",
  "7100001": "健康保険・厚生年金保険資格取得確認および標準報酬決定通知書",
  // 7100002: 7100001 の新様式（2026年10月頃から e-Gov で発行。ルートタグ N7100002）。
  // XSL の <title> も同じ名称で、XML のタグ構成（<_被保険者>/<被保険者漢字氏名> 等）も同じ。
  "7100002": "健康保険・厚生年金保険資格取得確認および標準報酬決定通知書",
  "7120002": "健康保険・厚生年金保険資格喪失確認通知書",
  // 7120003: 7120002 の新様式（7100002 と同じく 2026-10-02 から）。title・タグ構成とも 7120002 と同じ
  "7120003": "健康保険・厚生年金保険資格喪失確認通知書",
  "7130001": "健康保険・厚生年金保険被保険者標準報酬決定通知書",
  "7140001": "健康保険・厚生年金保険被保険者標準報酬改定通知書",
  "7150001": "健康保険・厚生年金保険被保険者賞与額決定通知書",
  // 7160001: 2026-05 に「存在しない」として外していた（当時の名前「賞与支払届」は誤り）が、
  // 実際は月額変更届の不該当通知として届く（2026-07〜11 に8件）。1人1ファイル。
  "7160001": "健康保険・厚生年金保険被保険者標準報酬月額改定不該当通知書",
  "7170003": "健康保険被扶養者（異動）決定通知書",
  "7180001": "厚生年金保険70歳以上被用者該当および標準報酬月額相当額のお知らせ",
  "7200001": "厚生年金保険70歳以上被用者標準報酬月額相当額決定のお知らせ",
  "7210001": "厚生年金保険70歳以上被用者標準報酬月額相当額改定のお知らせ",
  "7220001": "厚生年金保険70歳以上被用者標準賞与額相当額のお知らせ",
};

export const DOCUMENT_NAMES: Record<string, string> = {
  ...SHAHO_NOTICE_TITLES,
  henrei: "返戻のお知らせ",
  kagami: "日本年金機構からのお知らせ",
};

/**
 * 通知書番号から通知書名を取得
 */
export function getDocumentName(documentType: string): string {
  return DOCUMENT_NAMES[documentType] || documentType;
}

/**
 * 被保険者名リストから「様」付きファイル名を生成
 * @param names 被保険者名のリスト
 * @returns "山田太郎様" or "山田太郎様他1名"
 */
export function formatInsuredPersonNames(names: string[]): string {
  if (names.length === 0) {
    return "";
  }

  const firstName = sanitizeFileName(names[0]);
  if (names.length === 1) {
    return `${firstName}様`;
  }

  const othersCount = names.length - 1;
  return `${firstName}様他${othersCount}名`;
}

/**
 * PDFファイル名を生成
 * @param names 被保険者名のリスト
 * @param documentType 通知書番号（7130001, 7200001等）
 * @returns "{名前}様{他N名}_{通知書名}.pdf"
 */
export function generatePdfFilename(
  names: string[],
  documentType: string
): string {
  const personPart = formatInsuredPersonNames(names);
  const documentName = getDocumentName(documentType);
  return `${personPart}_${documentName}.pdf`;
}

/**
 * 7140001/7210001用のPDFファイル名を生成（改定年月を含む）
 * @param revisionDate 改定年月（例: "R7年11月"）
 * @param documentType 通知書番号（7140001, 7210001）
 * @returns "{改定年月}_{通知書名}.pdf"
 */
export function generatePdfFilenameFor7140001(
  revisionDate: string,
  documentType: string
): string {
  const documentName = getDocumentName(documentType);
  return `${revisionDate}_${documentName}.pdf`;
}

/**
 * 7210001用のPDFファイル名を生成（改定年月を含む） - 7140001と同じ形式
 * @param revisionDate 改定年月（例: "R7年11月"）
 * @param documentType 通知書番号（7210001）
 * @returns "{改定年月}_{通知書名}.pdf"
 */
export function generatePdfFilenameFor7210001(
  revisionDate: string,
  documentType: string
): string {
  return generatePdfFilenameFor7140001(revisionDate, documentType);
}

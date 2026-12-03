import { describe, it, expect } from 'vitest';
import {
  detectFixedNameFromPdfText,
  extractKoyouInsuredNameFromPdfText,
  getArrivalNumberPrefixedPdfTitle,
  isArrivalNumberPdfFileName,
} from '../lib/pdf-title-detector';

describe('getArrivalNumberPrefixedPdfTitle', () => {
  it('{到達番号}-{連番}_{帳票名}.pdf から帳票名を返す', () => {
    expect(
      getArrivalNumberPrefixedPdfTitle(
        '202611182013471913-0001_雇用保険被保険者証、資格取得等確認通知書(被保険者用).pdf'
      )
    ).toBe('雇用保険被保険者証、資格取得等確認通知書(被保険者用).pdf');
    expect(getArrivalNumberPrefixedPdfTitle('202611182013471913_通知書.pdf')).toBe('通知書.pdf');
  });

  it('OS形式（10桁）・到達番号だけ・お知らせPDFは対象外', () => {
    expect(getArrivalNumberPrefixedPdfTitle('2501793096_雇用保険被保険者資格取得等確認通知書.pdf')).toBeNull();
    expect(getArrivalNumberPrefixedPdfTitle('202611131552311521.pdf')).toBeNull();
    expect(getArrivalNumberPrefixedPdfTitle('厚労省からのお知らせ（20210501）.pdf')).toBeNull();
  });
});

describe('extractKoyouInsuredNameFromPdfText', () => {
  // 実物（pdfjs 抽出）の並びを写したもの。氏名・番号は架空
  it('資格取得等確認通知書（被保険者用）: 生年月日の後ろの半角カナ氏名を取る', () => {
    const text =
      '（被保険者通知用）  被保険者番号   資格取得年月日 被保険者氏名 事業所名略称 様式第7号  ' +
      '雇用保険被保険者証  雇用保険被保険者資格取得等確認通知書  品川   公共職業安定所長 ' +
      '0000-000000-0   R081022   R081016   1   0000-000000-0  生年月日 (元号－年月日) 2 大正   3 昭和 4 平成   5 令和  ' +
      '3   490321 ﾔﾏﾀﾞ   ﾊﾅｺ   3   490321 ﾔﾏﾀﾞ   ﾊﾅｺ 株式会社   見本';
    expect(extractKoyouInsuredNameFromPdfText(text)).toBe('ﾔﾏﾀﾞ ﾊﾅｺ');
  });

  it('資格喪失確認通知書: 長音が半角ハイフンでも取り、長音記号ｰにそろえる', () => {
    const text =
      '雇用保険被保険者資格喪失確認通知書（事業主通知用） 被保険者氏名 性別 1 離職以外の理由 ' +
      'ﾙ- ｽﾐｽ 1 3 620521 2 0000-000000-0 0 株式会社 見本 59';
    expect(extractKoyouInsuredNameFromPdfText(text)).toBe('ﾙｰ ｽﾐｽ');
  });

  it('育児休業給付金支給決定通知書: 被保険者番号の後ろの氏名を取る', () => {
    const text =
      '交付 令和 年 月 日 氏 名 休 業 開 始 年 月 日 育児休業給付金支給決定通知書（被保険者通知用） ' +
      '0000-000000-0 ｽｽﾞｷ ﾐｸ 女 4-050203 5-080808 081125';
    expect(extractKoyouInsuredNameFromPdfText(text)).toBe('ｽｽﾞｷ ﾐｸ');
  });

  it('1文字ずつ空いた事業所名カナは氏名にしない（事業主控は null）', () => {
    const text =
      '雇用保険 事業主控 5.事業所の名称 適 用 事 業 所 設 置 届 ｶ ﾌ ﾞ ｼ ｷ ｶ ﾞ ｲ ｼ ﾔ ﾐ ﾎ ﾝ';
    expect(extractKoyouInsuredNameFromPdfText(text)).toBeNull();
  });

  it('氏名が無い・候補が2種類以上なら null（リネームしない）', () => {
    expect(extractKoyouInsuredNameFromPdfText('被保険者氏名 フリガナ（カタカナ） ****')).toBeNull();
    expect(extractKoyouInsuredNameFromPdfText('19.区分－氏名（ｶﾅ） 区分')).toBeNull();
    expect(extractKoyouInsuredNameFromPdfText('ﾔﾏﾀﾞ ﾊﾅｺ 1 ｻﾄｳ ｼﾞﾛｳ')).toBeNull();
    expect(extractKoyouInsuredNameFromPdfText('')).toBeNull();
  });
});

describe('isArrivalNumberPdfFileName', () => {
  it('18桁の到達番号.pdf だけを対象にする', () => {
    expect(isArrivalNumberPdfFileName('202611131552311521.pdf')).toBe(true);
    expect(isArrivalNumberPdfFileName('202611131552311521.PDF')).toBe(true);
    expect(isArrivalNumberPdfFileName('7100001.pdf')).toBe(false);
    expect(isArrivalNumberPdfFileName('202611131552311521-0001_通知書.pdf')).toBe(false);
    expect(isArrivalNumberPdfFileName('202611131552311521.xml')).toBe(false);
  });
});

describe('detectFixedNameFromPdfText', () => {
  it('字間が空いた「名称、所在地等変更届」の受付控えを判定する', () => {
    // 労働局の受付控えPDF（pdfjs 抽出）は字間に空白が入る
    const text =
      '到達番号:200001010000000000 受付番号:200001010000000001 受付(電子申請) ' +
      '令和08年1月1日 東京労働局 様式第2号 （第5条関係） 労働保険 名 称 、 所 在 地 等 変 更 届 種 別';
    expect(detectFixedNameFromPdfText(text)).toBe('労働保険名称所在地変更届.pdf');
  });

  it('保険関係成立届を判定する', () => {
    expect(detectFixedNameFromPdfText('様式第1号 労働保険 保 険 関 係 成 立 届 （継続）')).toBe(
      '労働保険関係成立届.pdf'
    );
  });

  it('概算・確定保険料申告書と概算保険料申告書を区別する', () => {
    expect(detectFixedNameFromPdfText('労働保険 概算・確定保険料 申告書')).toBe(
      '労働保険概算・確定保険料申告書.pdf'
    );
    expect(detectFixedNameFromPdfText('労働保険 概算保険料申告書 （継続）')).toBe(
      '労働保険概算保険料申告書.pdf'
    );
  });

  it('冒頭に無い語（本文後半の注記）にはマッチしない', () => {
    const text = 'お知らせ '.repeat(200) + '保険関係成立届';
    expect(detectFixedNameFromPdfText(text)).toBeNull();
  });

  it('該当しない帳票は null', () => {
    expect(detectFixedNameFromPdfText('健康保険・厚生年金保険 資格取得確認通知書')).toBeNull();
    expect(detectFixedNameFromPdfText('')).toBeNull();
  });
});

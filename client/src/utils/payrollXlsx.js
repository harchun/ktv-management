// Build the gossip-payroll xlsx by cloning the reference workbook structure.
// The layout template (client/public/payroll-template.xlsx) carries the
// reference Google Sheet's exact cols, row heights, fonts, fills, borders
// and merges (xl/styles.xml + xl/theme copied verbatim), so the downloaded
// file looks pixel-identical to the reference; only cell VALUES are replaced.
import JSZip from 'jszip';

// 28 columns A..AB
export const COLL = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AA', 'AB'];

// <cols> block copied from the reference sheet (widths in reference font units)
const COLS_XML = '<cols><col customWidth="1" min="1" max="1" width="4.44"/><col customWidth="1" min="2" max="2" width="7.11"/><col customWidth="1" min="3" max="3" width="8.56"/><col customWidth="1" min="4" max="4" width="3.78"/><col customWidth="1" min="5" max="5" width="4.44"/><col customWidth="1" min="6" max="6" width="6.22"/><col customWidth="1" min="7" max="7" width="11.44"/><col customWidth="1" min="8" max="8" width="6.22"/><col customWidth="1" min="9" max="9" width="7.22"/><col customWidth="1" min="10" max="12" width="8.0"/><col customWidth="1" min="13" max="13" width="7.11"/><col customWidth="1" min="14" max="14" width="6.22"/><col customWidth="1" min="15" max="15" width="4.56"/><col customWidth="1" min="16" max="16" width="5.89"/><col customWidth="1" min="17" max="18" width="4.56"/><col customWidth="1" min="19" max="20" width="8.0"/><col customWidth="1" min="21" max="28" width="6.78"/></cols>';

const SHEET_OPEN = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr customHeight="1" defaultColWidth="11.22" defaultRowHeight="15.0"/>' + COLS_XML + '<sheetData>';
const SHEET_CLOSE = (merges) =>
  `</sheetData><mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells><printOptions/><pageMargins bottom="0.2362204724409449" footer="0.0" header="0.0" left="0.2362204724409449" right="0.2362204724409449" top="0.2362204724409449"/><pageSetup fitToHeight="0" paperSize="9" orientation="landscape"/></worksheet>`;

// per-column style ids (from reference styles.xml cellXfs)
const ROW1_STYLE = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 4, 4, 4, 4, 4, 4, 4, 4];
const ROW2_STYLE = [5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 4, 4, 4, 4, 4, 4, 4, 4];
// header row: label index into sharedStrings (= column index), style per column
const HDR_STYLE = [8, 9, 10, 11, 11, 10, 9, 10, 12, 10, 10, 10, 13, 10, 10, 14, 8, 8, 8, 10, 4, 4, 4, 4, 4, 4, 4, 4];
// data rows: [filled style, empty style] per column A..T
const DATA_STYLE = [
  [15, 28], // A 編號
  [9, 9], // B 名子 (gray)
  [8, 10], // C 日保/節拆
  [14, 14], // D 保薪天數
  [14, 14], // E 節拆天數
  [22, 22], // F 總節數
  [9, 9], // G 經紀人 (gray)
  [10, 38], // H 經紀費
  [12, 12], // I 經紀費合計
  [12, 12], // J 保薪薪資
  [10, 10], // K 節拆薪資
  [10, 10], // L 應發薪資
  [20, 20], // M 扣帶檯費
  [20, 20], // N 清潔費
  [8, 8], // O 訂桌
  [19, 20], // P 自補
  [19, 20], // Q 事假
  [19, 20], // R 遲到
  [19, 19], // S 第一週訂桌 (manual in reference; no DB field)
  [10, 10], // T 檯費實發
];
const TOTAL_IDX = 20; // sharedStrings index of 合計
// DB field per column (index = column index); null = no value
const FIELD = ['小姐編號', '名子', '日保節拆', '保薪天數', '節拆天數', '總節數', '經紀人', '經紀費', '經紀費合計', '保薪薪資', '節拆薪資', '應發薪資', '帶檯費', '清潔費', '訂桌', '自補', '事假', '遲到', null, '檯費實發'];
// columns summed in the 合計 row (index = column index)
const SUM_COLS = [3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 15, 17, 19];
const BLOCK1_ROWS = 28; // reference block split: 28 data rows per title band

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const cellXml = (col, r, s, v, isStr) => {
  const base = `<c r="${col}${r}" s="${s}"`;
  if (v === null || v === undefined || v === '') return `${base}/>`;
  if (!isStr) return `${base}><v>${v}</v></c>`;
  return `${base} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
};

const dataRowXml = (r, row) => {
  const values = FIELD.map((key, i) => {
    if (key === null) return null;
    let v = row[key];
    if (v === null || v === undefined || v === '') return null;
    const s = String(v);
    const n = Number(v);
    if (key === '訂桌' || key === '事假') return /^-?\d+(\.\d+)?$/.test(s) ? n : s; // numeric or "0+1" text
    return Number.isFinite(n) ? n : s;
  });
  const cells = COLL.map((col, i) => {
    if (i >= 20) return `<c r="${col}${r}" s="4"/>`;
    const v = values[i];
    const [sF, sE] = DATA_STYLE[i];
    return cellXml(col, r, v === null || v === '' ? sE : sF, v, v !== null && typeof v === 'string');
  }).join('');
  return `<row r="${r}" ht="19.5" customHeight="1">${cells}</row>`;
};

const headerRowXml = (r, ht) => {
  const cells = COLL.map((col, i) => {
    if (i >= 20) return `<c r="${col}${r}" s="4"/>`;
    return `<c r="${col}${r}" s="${HDR_STYLE[i]}" t="s"><v>${i}</v></c>`;
  }).join('');
  return `<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cells}</row>`;
};

const titleRowXml = (r, ht, styles, titleVal) => {
  const cells = COLL.map((col, i) => {
    if (i >= 20) return `<c r="${col}${r}" s="4"/>`;
    if (i === 0 && titleVal !== undefined) return cellXml(col, r, styles[0], titleVal, true);
    return `<c r="${col}${r}" s="${styles[i]}"/>`;
  }).join('');
  return `<row r="${r}" ht="${ht}" customHeight="1">${cells}</row>`;
};

const totalRowXml = (r, rows) => {
  const totals = SUM_COLS.map((ci) => rows.reduce((s, row) => s + (Number(row[FIELD[ci]]) || 0), 0));
  const hasAny = rows.some((row) => SUM_COLS.some((ci) => row[FIELD[ci]] !== null && row[FIELD[ci]] !== undefined && row[FIELD[ci]] !== ''));
  const cells = COLL.map((col, i) => {
    if (i >= 20) return `<c r="${col}${r}" s="4"/>`;
    if (i === 0) return `<c r="${col}${r}" s="28"/>`;
    if (i === 1) return `<c r="${col}${r}" s="9" t="s"><v>${TOTAL_IDX}</v></c>`;
    const ti = SUM_COLS.indexOf(i);
    if (ti === -1) return `<c r="${col}${r}" s="${DATA_STYLE[i][1]}"/>`;
    const v = hasAny ? totals[ti] : null;
    return cellXml(col, r, v ? DATA_STYLE[i][0] : DATA_STYLE[i][1], v, false);
  }).join('');
  return `<row r="${r}" ht="19.5" customHeight="1">${cells}</row>`;
};

// weeks: [{ label, title, rows: [{小姐編號, 名子, ...}] }]
export async function buildPayrollXlsx(weeks, templateBuf) {
  const tzip = await JSZip.loadAsync(templateBuf);
  const out = new JSZip();
  out.file('xl/styles.xml', await tzip.file('xl/styles.xml').async('arraybuffer'));
  out.file('xl/theme/theme1.xml', await tzip.file('xl/theme/theme1.xml').async('arraybuffer'));
  out.file('xl/sharedStrings.xml', await tzip.file('xl/sharedStrings.xml').async('arraybuffer'));

  const usedNames = new Set();
  const sheetNames = [];
  weeks.forEach((w, i) => {
    let name = String(w.label || '').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || `週${i + 1}`;
    while (usedNames.has(name)) name = name.slice(0, 28) + '~';
    usedNames.add(name);
    sheetNames.push(name);
  });

  out.file('xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    sheetNames.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    `</sheets><calcPr/></workbook>`);

  out.file('xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheetNames.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${weeks.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId${weeks.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
    `<Relationship Id="rId${weeks.length + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>` +
    '</Relationships>');

  out.file('[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheetNames.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    '</Types>');

  out.file('_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>');

  weeks.forEach((w, i) => {
    const rows = w.rows || [];
    const N = rows.length;
    const n1 = Math.min(BLOCK1_ROWS, N);
    const hasBlock2 = N > BLOCK1_ROWS;
    const merges = ['A1:T2'];
    let xml = SHEET_OPEN;
    // title band (rows 1-2, ht 16.5)
    xml += titleRowXml(1, 16.5, ROW1_STYLE, w.title);
    xml += titleRowXml(2, 16.5, ROW2_STYLE, undefined);
    xml += headerRowXml(3, 34.5);
    for (let k = 0; k < n1; k++) xml += dataRowXml(4 + k, rows[k]);
    let totalAt;
    if (hasBlock2) {
      merges.push('A32:T33');
      xml += titleRowXml(32, 19.5, ROW1_STYLE, w.title);
      xml += titleRowXml(33, 19.5, ROW2_STYLE, undefined);
      xml += headerRowXml(34, null);
      for (let k = 0; k < N - BLOCK1_ROWS; k++) xml += dataRowXml(35 + k, rows[BLOCK1_ROWS + k]);
      totalAt = 35 + (N - BLOCK1_ROWS);
    } else {
      totalAt = 4 + N;
    }
    if (N > 0) xml += totalRowXml(totalAt, rows);
    xml += SHEET_CLOSE(merges);
    out.file(`xl/worksheets/sheet${i + 1}.xml`, xml);
  });

  return out.generateAsync({ type: 'arraybuffer', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

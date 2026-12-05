// Import 公關週薪 xlsx into gossip_payrolls (no external deps)
process.chdir('/home/harchun/ktv-management');
require('dotenv').config();
const mysql = require('mysql2/promise');
const fs = require('fs');
const { execSync } = require('child_process');

const tmpdir = '/tmp/gxlsx';
execSync(`rm -rf ${tmpdir} && mkdir -p ${tmpdir} && unzip -o -q /home/harchun/.hermes/cache/scratch/g.xlsx -d ${tmpdir}`);

// ---- shared strings ----
const sstXml = fs.readFileSync(`${tmpdir}/xl/sharedStrings.xml`, 'utf8');
const sst = [];
for (const m of sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
  let txt = '';
  for (const t of m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) txt += t[1];
  sst.push(txt.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#10;/g, '\n'));
}

// ---- sheet reader ----
function colIdx(ref) { let n = 0; for (const ch of ref) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
function readSheet(target) {
  const xml = fs.readFileSync(`${tmpdir}/xl/${target}`, 'utf8');
  const out = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {};
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const colM = attrs.match(/r="([A-Z]+)\d+"/);
      if (!colM) continue;
      const cIdx = colIdx(colM[1]);
      const tM = attrs.match(/t="([^"]+)"/);
      const type = tM ? tM[1] : null;
      let val = '';
      const vM = inner.match(/<v>([\s\S]*?)<\/v>/);
      if (vM) val = type === 's' ? (sst[parseInt(vM[1])] || '') : vM[1];
      else {
        const isM = inner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
        if (isM) val = isM[1];
      }
      if (val !== '') cells[cIdx] = val;
    }
    if (Object.keys(cells).length) out.push(cells);
  }
  return out;
}
function sheetTarget(name) {
  const wb = fs.readFileSync(`${tmpdir}/xl/workbook.xml`, 'utf8');
  const rels = fs.readFileSync(`${tmpdir}/xl/_rels/workbook.xml.rels`, 'utf8');
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = wb.match(new RegExp(`<sheet [^>]*name="${esc}"[^>]*r:id="(rId\\d+)"`));
  if (!m) throw new Error('sheet not found: ' + name);
  const rm = rels.match(new RegExp(`<Relationship Id="${m[1]}"[^>]*Target="([^"]+)"`));
  return rm[1].replace(/^xl\//, '');
}

// ---- data mapping ----
// shared layout: 0 編號 1 名子 2 日保節拆 3 保薪天數 4 節拆天數 5 總節數 6 經紀人 7 經紀費
// 9 保薪薪資 10 節拆薪資 11 應發薪資 12 帶檯費 13 清潔費 14 訂桌 15 自補 16 事假 17 遲到 18 第一週訂桌 19 檯費實發
const SHEETS = ['1019~1025', '1026~1101', '1102~1108', '1109~1115', '1116~1122', '1123~1129'];
const YEAR = '2026';
const toNum = (v) => { if (v === undefined || v === null || String(v).trim() === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

(async () => {
  const pool = await mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    user: process.env.DB_USER || 'appuser',
    password: process.env.DB_PASSWORD || 'ktv2026',
    database: process.env.DB_NAME || 'ktv_management',
    multipleStatements: true,
  });
  await pool.execute(`DELETE FROM gossip_payrolls WHERE 備註 LIKE '[匯入]%'`);

  let total = 0;
  for (const sname of SHEETS) {
    const [a, b] = sname.split('~');
    const iso = (s) => `${YEAR}-${s.slice(0, 2)}-${s.slice(2)}`;
    const rows = readSheet(sheetTarget(sname));
    let count = 0;
    for (const r of rows) {
      const idRaw = String(r[0] || '').trim();
      const name = String(r[1] || '').trim();
      if (!/^\d{4}(\.0)?$/.test(idRaw) || !name) continue;
      const notes = [];
      if (r[18] !== undefined && String(r[18]).trim() !== '') notes.push(`第一週訂桌 ${r[18]}`);
      await pool.execute(
        `INSERT INTO gossip_payrolls
         (週期, 週期起, 週期止, 小姐編號, 名子, 日保節拆, 保薪天數, 節拆天數, 總節數, 經紀人, 經紀費, 經紀費合計,
          保薪薪資, 節拆薪資, 應發薪資, 帶檯費, 清潔費, 事假, 遲到, 訂桌, 自補, 備註加扣, 檯費實發, 備註)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          sname, iso(a), iso(b),
          idRaw.replace(/\.0$/, ''),
          name,
          toNum(r[2]), toNum(r[3]), toNum(r[4]), toNum(r[5]),
          (String(r[6] || '').trim() || null), toNum(r[7]), toNum(r[8]),
          toNum(r[9]), toNum(r[10]), toNum(r[11]),
          toNum(r[12]), toNum(r[13]), toNum(r[16]), toNum(r[17]),
          toNum(r[14]), toNum(r[15]), null,
          toNum(r[19]),
          '[匯入]' + (notes.length ? ' / ' + notes.join(' / ') : ''),
        ]
      );
      count++;
    }
    console.log(`${sname}: ${count}`);
    total += count;
  }
  const [res] = await pool.query('SELECT COUNT(*) AS n FROM gossip_payrolls');
  console.log(`TOTAL: ${total} imported, table now ${res[0].n}`);
  await pool.end();
})().catch(e => { console.error('IMPORT FAILED:', e.message); process.exit(1); });

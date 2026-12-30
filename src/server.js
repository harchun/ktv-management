require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = express();
const buildOpenApi = require('./openapi');
app.use(cors());
app.use(express.json());

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql',
  user: process.env.DB_USER || 'appuser',
  password: process.env.DB_PASSWORD || 'ktv2026',
  database: process.env.DB_NAME || 'ktv_management',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4'
});

const JWT_SECRET = process.env.JWT_SECRET || 'ktv-secret-2026';

function authenticate(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: '未授權' });
  try {
    req.user = jwt.verify(auth.replace('Bearer ', ''), JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'token 過期' }); }
}

// ==================== AUTH ====================
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password, 帳號, 密碼 } = req.body;
    const user_name = 帳號 || username;
    const user_pass = 密碼 || password;
    if (!user_name || !user_pass) {
      return res.status(400).json({ error: '帳號或密碼不能為空' });
    }
    const [rows] = await pool.execute('SELECT * FROM users WHERE 帳號 = ?', [user_name]);
    if (!rows.length || !bcrypt.compareSync(user_pass, rows[0].密碼)) {
      return res.status(401).json({ error: '帳號或密碼錯誤' });
    }
    const token = jwt.sign({ id: rows[0].用戶編號, username: rows[0].帳號, role: rows[0].角色 }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token, user: { id: rows[0].用戶編號, 帳號: rows[0].帳號, 角色: rows[0].角色 } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== CADRES ====================
app.get('/api/cadres', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM cadres ORDER BY CAST(幹部編號 AS UNSIGNED)');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/cadres', authenticate, async (req, res) => {
  try {
    const { 姓名, 暱稱, 等級, 聯絡方式, 電子信箱, 地址, 備註 } = req.body;
    const 幹部編號 = 'K' + Date.now().toString().slice(-8);
    await pool.execute(
      'INSERT INTO cadres (`幹部編號`, `姓名`, `暱稱`, `等級`, `聯絡方式`, `電子信箱`, `地址`, `備註`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [幹部編號, 姓名, 暱稱 || null, 等級 || '一般', 聯絡方式 || null, 電子信箱 || null, 地址 || null, 備註 || null]
    );
    const [rows] = await pool.execute('SELECT * FROM cadres WHERE `幹部編號` = ?', [幹部編號]);
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/cadres/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { 姓名, 等級, 聯絡方式, 暱稱 } = req.body;
    await pool.execute(
      'UPDATE cadres SET `姓名`=?, `等級`=?, `聯絡方式`=?, `暱稱`=? WHERE `幹部編號`=?',
      [姓名, 等級 || '一般', 聯絡方式 || null, 暱稱 || null, id]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/cadres/:id', authenticate, async (req, res) => {
  try {
    await pool.execute('DELETE FROM cadres WHERE `幹部編號` = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== CUSTOMERS ====================
app.get('/api/customers', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM customer_contacts ORDER BY `客戶編號`');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/customers', authenticate, async (req, res) => {
  try {
    const { 客戶姓名, 暱稱, 類別, 電話, 行動電話, LINE_ID, 生日, 特徵, 備註 } = req.body;
    if (!客戶姓名 || !String(客戶姓名).trim()) {
      return res.status(400).json({ error: '客戶姓名 為必填' });
    }
    // Duplicate name guard: reject if 客戶姓名 already exists
    const [dup] = await pool.execute(
      'SELECT `客戶編號`, `客戶姓名`, `類別` FROM customer_contacts WHERE TRIM(`客戶姓名`) = TRIM(?) LIMIT 1',
      [客戶姓名]
    );
    if (dup.length > 0) {
      return res.status(409).json({ error: `客戶「${dup[0].客戶姓名}」已存在（${dup[0].客戶編號}）`, existing: dup[0] });
    }
    const 客戶編號 = 'C' + Date.now().toString().slice(-8);
    await pool.execute(
      'INSERT INTO customer_contacts (`客戶編號`, `客戶姓名`, `暱稱`, `類別`, `電話`, `行動電話`, `LINE_ID`, `生日`, `特徵`, `備註`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [客戶編號, 客戶姓名, 暱稱 || null, 類別 || '一般', 電話 || null, 行動電話 || null, LINE_ID || null, 生日 || null, 特徵 || null, 備註 || null]
    );
    res.json({ 客戶編號, 客戶姓名, 暱稱, 類別: 類別 || '一般', 電話, 行動電話, LINE_ID, 生日, 特徵, 備註 });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/customers/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { 客戶姓名, 暱稱, 類別, 電話, 行動電話, LINE_ID, 生日, 特徵, 備註 } = req.body;
    await pool.execute(
      'UPDATE customer_contacts SET `客戶姓名`=?, `暱稱`=?, `類別`=?, `電話`=?, `行動電話`=?, `LINE_ID`=?, `生日`=?, `特徵`=?, `備註`=? WHERE `客戶編號`=?',
      [客戶姓名, 暱稱 || null, 類別 || '一般', 電話 || null, 行動電話 || null, LINE_ID || null, 生日 || null, 特徵 || null, 備註 || null, id]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/customers/:id', authenticate, async (req, res) => {
  try {
    await pool.execute('DELETE FROM customer_contacts WHERE `客戶編號` = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Customer visit history
app.get('/api/customers/:id/visits', async (req, res) => {
  try {
    const { id } = req.params;
    const [visits] = await pool.execute(
      'SELECT ds.*, cad.`姓名` as 幹部姓名, g.`暱稱` as 公關暱稱, g.`姓名` as 公關姓名 FROM daily_sales ds LEFT JOIN cadres cad ON ds.`幹部編號` = cad.`幹部編號` LEFT JOIN gossip g ON ds.`公關訂桌` = g.`公關編號` WHERE ds.`客戶編號` = ? ORDER BY ds.`日期` DESC',
      [id]
    );
    const lastVisit = visits[0]?.日期 || null;
    const daysSince = lastVisit ? Math.floor((Date.now() - new Date(lastVisit).getTime()) / 86400000) : null;
    res.json({ visits, daysSinceLastVisit: daysSince });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== DAILY SALES ====================
app.get('/api/daily-sales', async (req, res) => {
  try {
    const { start, end, cadre, customer } = req.query;
    let sql = `SELECT ds.*, c.\`客戶姓名\` as 客戶姓名, cad.\`姓名\` as 幹部姓名 
               FROM daily_sales ds 
               LEFT JOIN customer_contacts c ON ds.\`客戶編號\` = c.\`客戶編號\` 
               LEFT JOIN cadres cad ON ds.\`幹部編號\` = cad.\`幹部編號\` 
               WHERE 1=1`;
    const params = [];
    if (start) { sql += ' AND ds.`日期` >= ?'; params.push(start); }
    if (end) { sql += ' AND ds.`日期` <= ?'; params.push(end); }
    if (cadre) { sql += ' AND (cad.`姓名` LIKE ? OR cad.`暱稱` LIKE ?)'; params.push(`%${cadre}%`, `%${cadre}%`); }
    if (customer) { sql += ' AND (c.`客戶姓名` LIKE ? OR c.`暱稱` LIKE ?)'; params.push(`%${customer}%`, `%${customer}%`); }
    sql += ' ORDER BY ds.`日期` DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/daily-sales', authenticate, async (req, res) => {
  try {
    const {
      日期, 幹部編號, 幹部, 房號, 客戶編號, 客戶名, 人數,
      公司吸收額, 幹部吸收額, 餐酒, 包廂費, 坐檯費, 公關費用, 公關訂桌,
      進出全, 小潔, 服務費, 稅額, 業績, 現金, 信用, 簽帳, 其它, 備註
    } = req.body;
    const 營業編號 = 'DS' + Date.now().toString().slice(-8);
    await pool.execute(
      'INSERT INTO daily_sales (`營業編號`, `日期`, `幹部編號`, `幹部`, `房號`, `客戶編號`, `客戶名`, `人數`, `公關訂桌`, `公司吸收額`, `幹部吸收額`, `餐酒`, `包廂費`, `坐檯費`, `公關費用`, `進出全`, `小潔`, `服務費`, `稅額`, `業績`, `現金`, `信用`, `簽帳`, `其它`, `備註`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [營業編號, 日期, 幹部編號 || null, 幹部 || null, 房號 || null, 客戶編號 || null, 客戶名 || null, 人數 !== undefined && 人數 !== null ? 人數 : 1,
       公關訂桌 || null,
       Number(公司吸收額) || 0, Number(幹部吸收額) || 0, Number(餐酒) || 0, Number(包廂費) || 0, Number(坐檯費) || 0,
       Number(公關費用) || 0, Number(進出全) || 0, Number(小潔) || 0, Number(服務費) || 0, Number(稅額) || 0,
       Number(業績) || 0, Number(現金) || 0, Number(信用) || 0, Number(簽帳) || 0, Number(其它) || 0, 備註 || null]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/daily-sales/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      日期, 幹部編號, 幹部, 房號, 客戶編號, 客戶名, 人數,
      公司吸收額, 幹部吸收額, 餐酒, 包廂費, 坐檯費, 公關費用, 公關訂桌,
      進出全, 小潔, 服務費, 稅額, 業績, 現金, 信用, 簽帳, 其它, 備註
    } = req.body;
    await pool.execute(
      'UPDATE daily_sales SET `日期`=?, `幹部編號`=?, `幹部`=?, `房號`=?, `客戶編號`=?, `客戶名`=?, `人數`=?, `公關訂桌`=?, `公司吸收額`=?, `幹部吸收額`=?, `餐酒`=?, `包廂費`=?, `坐檯費`=?, `公關費用`=?, `進出全`=?, `小潔`=?, `服務費`=?, `稅額`=?, `業績`=?, `現金`=?, `信用`=?, `簽帳`=?, `其它`=?, `備註`=? WHERE `營業編號`=?',
      [日期, 幹部編號 || null, 幹部 || null, 房號 || null, 客戶編號 || null, 客戶名 || null, 人數 !== undefined && 人數 !== null ? 人數 : 1,
       公關訂桌 || null,
       Number(公司吸收額) || 0, Number(幹部吸收額) || 0, Number(餐酒) || 0, Number(包廂費) || 0, Number(坐檯費) || 0,
       Number(公關費用) || 0, Number(進出全) || 0, Number(小潔) || 0, Number(服務費) || 0, Number(稅額) || 0,
       Number(業績) || 0, Number(現金) || 0, Number(信用) || 0, Number(簽帳) || 0, Number(其它) || 0, 備註 || null, id]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/daily-sales/:id', authenticate, async (req, res) => {
  try {
    await pool.execute('DELETE FROM daily_sales WHERE 營業編號 = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Stats
// ==================== PUBLIC STATS API (no auth, rate-limited) ====================
// API discovery: public index of available JSON endpoints
const apiDocs = {
  name: '日月星辰 KTV 管理系統 JSON API',
  base: 'https://ktv.fakertw.com/api',
  auth: '以下 GET 端點免登入；寫入端點仍需 Bearer token',
  endpoints: [
    { path: '/stats/months', desc: '有資料的月份列表（新→舊）' },
    { path: '/stats/summary', desc: '總消費彙總', params: 'start, end' },
    { path: '/stats/table-usage', desc: '自訂桌統計（按公關）', params: 'month 或 start/end, level' },
    { path: '/stats/table-usage-details', desc: '自訂桌明細', params: 'cadre + month 或 start/end' },
    { path: '/stats/cadre-table', desc: '幹桌統計（按公關訂桌）', params: 'month 或 start/end' },
    { path: '/stats/cadre-table-details', desc: '幹桌明細', params: 'gossip + month 或 start/end' },
    { path: '/stats/company-table', desc: '公司桌統計', params: 'month 或 start/end' },
    { path: '/stats/company-table-details', desc: '公司桌明細', params: 'customer（客戶名） + month 或 start/end' },
    { path: '/stats/cadre-performance', desc: '幹部業績', params: 'month' },
    { path: '/stats/daily-summary', desc: '每日消費彙總', params: 'month 或 start/end' },
    { path: '/stats/table-analysis', desc: '訂桌分析（下滑幹部/流失客戶/建議動作）', params: 'start, end（必需）' },
    { path: '/stats/gossip-self', desc: '訂桌分析（幹部訂桌 × 自訂桌，皆為公關小姐相關：幹部訂桌=公關訂桌有值；自訂桌=cadres.等級「公關」公關自訂，不含其他等級：總覽/公關排行/經紀人/公關自訂/TOP客戶/日趨勢/多月份比較 monthly）', params: 'start, end（選填，預設近6月）' },
    { path: '/stats/gossip-self-details', desc: '訂桌分析明細（一桌一列，含類型/公關/業績/公關費用）', params: 'start, end（選填）' },
    { path: '/customer-relations', desc: '主客名單（60天3次以上）', params: 'start, end（選填）' },
    { path: '/inactive-customers', desc: '40天無來訪客戶' },
    { path: '/daily-sales', desc: '每日銷售明細（全量逐筆）', params: 'start, end（選填）' },
    { path: '/cadres', desc: '幹部名單' },
    { path: '/customers', desc: '客戶名單' },
    { path: '/customers/:id/visits', desc: '客戶來訪紀錄' },
    { path: '/gossip', desc: '公關名單' },
    { path: '/brokers', desc: '經紀人名單' },
  ],
  example: 'https://ktv.fakertw.com/api/stats/table-usage?month=2026-09',
};
app.get('/api', (req, res) => { res.json(apiDocs); });

// HTML documentation page
app.get('/api/docs', (req, res) => {
  const rows = apiDocs.endpoints.map((e) => `
    <tr>
      <td class="p"><code>GET ${e.path}</code></td>
      <td>${e.desc}</td>
      <td>${e.params || '—'}</td>
    </tr>`).join('');
  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>API 文件 - 日月星辰 KTV</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, "Microsoft JhengHei", "PingFang TC", sans-serif; background: #0c0c1d; color: #eee; padding: 32px 16px; }
  .wrap { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 26px; margin-bottom: 8px; background: linear-gradient(90deg, #f39c12, #e74c3c); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
  .sub { color: #888; margin-bottom: 20px; font-size: 14px; }
  .card { background: #1a1a2e; border: 1px solid #333; border-radius: 12px; padding: 20px; margin-bottom: 20px; }
  .card h2 { font-size: 16px; margin-bottom: 12px; color: #f39c12; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; padding: 10px 12px; border-bottom: 2px solid #333; color: #888; font-weight: 600; }
  td { padding: 10px 12px; border-bottom: 1px solid #2a2a3e; vertical-align: top; }
  .p code { color: #4ECDC4; font-family: Consolas, monospace; font-size: 12px; }
  .note { background: rgba(52, 152, 219, 0.1); border: 1px solid rgba(52, 152, 219, 0.4); border-radius: 8px; padding: 12px 16px; font-size: 13px; margin-bottom: 20px; color: #9fd3f5; }
  pre { background: #0c0c1d; border: 1px solid #333; border-radius: 8px; padding: 12px; overflow-x: auto; font-size: 12px; color: #96CEB4; font-family: Consolas, monospace; }
  a { color: #f39c12; }
</style>
</head>
<body>
<div class="wrap">
  <h1>日月星辰 KTV JSON API</h1>
  <div class="sub">${apiDocs.base} ・公開端點免登入</div>
  <div class="note">
    寫入端點（增刪改）仍需 Bearer token：<br>
    1. POST <code>/api/auth/login</code> 取得 token<br>
    2. 請求頭加 <code>Authorization: Bearer &lt;token&gt;</code>
  </div>
  <div class="card">
    <h2>端點清單</h2>
    <table>
      <thead><tr><th>端點</th><th>說明</th><th>參數</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <div class="card">
    <h2>curl 範例</h2>
    <pre>curl https://ktv.fakertw.com/api/stats/table-usage?month=2026-09
curl "https://ktv.fakertw.com/api/stats/table-analysis?start=2026-09-01&amp;end=2026-09-30"
curl -H "Authorization: Bearer &lt;token&gt;" https://ktv.fakertw.com/api/daily-sales</pre>
  </div>
</div>
</body>
</html>`;
  res.type('html').send(html);
});

// OpenAPI 3.0 spec (importable by n8n / Postman / Swagger)
app.get('/api/openapi.json', (req, res) => {
  res.json(buildOpenApi());
});
app.get('/api/stats/months', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT DISTINCT LEFT(`日期`, 7) as month FROM daily_sales ORDER BY month DESC'
    );
    res.json(rows.map(r => r.month));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/stats/table-usage', async (req, res) => {
  try {
    const { month, level, start, end } = req.query;
    let sql = `SELECT
      cad.\`幹部編號\`,
      cad.\`姓名\` as 幹部,
      cad.\`等級\`,
      COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as 次數,
      SUM(ds.\`現金\` + ds.\`信用\` + ds.\`簽帳\` + ds.\`其它\`) as 總消費,
      SUM(ds.\`業績\`) as 業績,
      GROUP_CONCAT(DISTINCT ds.\`客戶名\`) as 客戶列表
      FROM daily_sales ds
      LEFT JOIN cadres cad ON ds.\`幹部編號\` = cad.\`幹部編號\`
      WHERE 1=1`;
    const params = [];
    if (month) { sql += ' AND LEFT(ds.\`日期\`, 7) = ?'; params.push(month); }
    if (start && end) { sql += ' AND LEFT(ds.\`日期\`, 10) >= ? AND LEFT(ds.\`日期\`, 10) <= ?'; params.push(start, end); }
    if (level && level !== '全部') { sql += ' AND cad.\`等級\` = ?'; params.push(level); }
    sql += ' GROUP BY cad.\`幹部編號\`, cad.\`姓名\`, cad.\`等級\` ORDER BY 總消費 DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/stats/table-usage-details', async (req, res) => {
  try {
    const { cadre, month, start, end } = req.query;
    if (!cadre) return res.status(400).json({ error: 'cadre required (幹部 姓名)' });
    let sql = `SELECT
      ds.\`日期\`, ds.\`客戶名\`,
      SUM(ds.\`現金\` + ds.\`信用\` + ds.\`簽帳\` + ds.\`其它\`) as 總消費,
      SUM(ds.\`業績\`) as 業績
      FROM daily_sales ds
      JOIN cadres cad ON ds.\`幹部編號\` = cad.\`幹部編號\`
      WHERE cad.\`姓名\` = ?`;
    const params = [cadre];
    if (start && end) { sql += ' AND LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?'; params.push(start, end); }
    else if (month) { sql += ' AND LEFT(ds.\`日期\`, 7) = ?'; params.push(month); }
    else { sql += ' AND ds.\`日期\` >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)'; }
    sql += ' GROUP BY ds.\`日期\`, ds.\`客戶名\` ORDER BY ds.\`日期\` DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/stats/cadre-table', async (req, res) => {
  try {
    const { month, level, start, end } = req.query;
    let sql = `SELECT
      g.\`姓名\` as 公關,
      COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as 紀錄數,
      SUM(ds.\`現金\` + ds.\`信用\` + ds.\`簽帳\` + ds.\`其它\`) as 總消費
      FROM daily_sales ds
      LEFT JOIN cadres cad ON ds.\`幹部編號\` = cad.\`幹部編號\`
      LEFT JOIN gossip g ON ds.\`公關訂桌\` = g.\`公關編號\`
      WHERE ds.\`公關訂桌\` IS NOT NULL AND ds.\`公關訂桌\` != ''`;
    const params = [];
    if (start && end) { sql += ' AND LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?'; params.push(start, end); }
    else if (month) { sql += ' AND LEFT(ds.\`日期\`, 7) = ?'; params.push(month); }
    if (level && level !== '全部') { sql += ' AND cad.\`等級\` = ?'; params.push(level); }
    sql += ' GROUP BY g.\`姓名\` ORDER BY 總消費 DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});


app.get('/api/stats/cadre-table-details', async (req, res) => {
  try {
    const { gossip, month, start, end } = req.query;
    if (!gossip) return res.status(400).json({ error: 'gossip required (公關 姓名)' });
    let sql = `SELECT
      ds.\`日期\`,
      ds.\`客戶名\`,
      g.\`姓名\` as 公關,
      ds.\`幹部\`,
      SUM(ds.\`現金\` + ds.\`信用\` + ds.\`簽帳\` + ds.\`其它\`) as 總消費
      FROM daily_sales ds
      LEFT JOIN gossip g ON ds.\`公關訂桌\` = g.\`公關編號\`
      WHERE g.\`姓名\` = ?`;
    const params = [gossip];
    if (start && end) { sql += ' AND LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?'; params.push(start, end); }
    else if (month && month !== '全部') { sql += ' AND LEFT(ds.\`日期\`, 7) = ?'; params.push(month); }
    else { sql += ' AND ds.\`日期\` >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)'; }
    sql += ' GROUP BY ds.\`日期\`, ds.\`客戶名\`, g.\`姓名\`, ds.\`幹部\` ORDER BY ds.\`日期\` DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== 訂桌分析（幹部訂桌 × 自訂桌，皆為公關小姐相關） ====================
// 幹部訂桌：公關訂桌 有值（公關小姐訂桌）
// 自訂桌：公關小姐自己開發、自己當幹部 → cadres.等級 = '公關'（不含行政/場部/常董/管理層等非公關數據）
const AMT_SQL = 'SUM(ds.`現金` + ds.`信用` + ds.`簽帳` + ds.`其它`)';
const CUST_SQL = "COALESCE(NULLIF(TRIM(ds.`客戶名`), ''), '未知')";
const HAS_G = 'ds.`公關訂桌` IS NOT NULL AND ds.`公關訂桌` != \'\'';
const HAS_S = "cad.`等級` = '公關'";
const CADRE_JOIN = 'LEFT JOIN cadres cad ON ds.`幹部` = cad.`姓名`';
const SCOPE_WHERE = '(' + HAS_G + ' OR ' + HAS_S + ')';
const last6mStart = () => new Date(Date.now() - 182 * 86400000).toISOString().slice(0, 10);
const G_SELF_DEFAULT = () => ({ s: last6mStart(), e: new Date().toISOString().slice(0, 10) });

app.get('/api/stats/gossip-self', async (req, res) => {
  try {
    const s = req.query.start || G_SELF_DEFAULT().s;
    const e = req.query.end || G_SELF_DEFAULT().e;
    const range = 'LEFT(ds.`日期`,10) BETWEEN ? AND ?';

    // 1. Overview by type
    const sqlType = 'SELECT CASE WHEN ' + HAS_G + " THEN 'gossip' ELSE 'self' END AS t,\n" +
      'COUNT(*) AS 紀錄數,\n' +
      'COUNT(DISTINCT CONCAT(LEFT(ds.`日期`,10), ' + CUST_SQL + ')) AS 桌數,\n' +
      'SUM(ds.`業績`) AS 業績, ' + AMT_SQL + ' AS 總消費,\n' +
      'SUM(ds.`公關費用`) AS 公關費用, SUM(ds.`包廂費`) AS 包廂費,\n' +
      'COUNT(DISTINCT ' + CUST_SQL + ') AS 顧客數,\n' +
      'COUNT(DISTINCT ds.`幹部`) AS 幹部數,\n' +
      'COUNT(DISTINCT ds.`公關訂桌`) AS 公關數\n' +
      'FROM daily_sales ds\n' + CADRE_JOIN + '\n' +
      'WHERE ' + SCOPE_WHERE + ' AND ' + range + '\n' +
      'GROUP BY t';
    const [typeRows] = await pool.execute(sqlType, [s, e]);
    const m = {};
    typeRows.forEach((r) => { m[r.t] = r; });
    const g = m.gossip || {}, sf = m.self || {};
    const totalTables = Number(g.桌數 || 0) + Number(sf.桌數 || 0);
    const totalPerf = Number(g.業績 || 0) + Number(sf.業績 || 0);
    const pct = (a, b) => (b > 0 ? Math.round((Number(a || 0) / b) * 1000) / 10 : 0);

    // 2. Gossip ranking
    const sqlGossip = 'SELECT ds.`公關訂桌` AS 公關編號,\n' +
      "COALESCE(NULLIF(g.`姓名`, ''), g.`暱稱`, '未建檔') AS 姓名,\n" +
      'g.`暱稱` AS 暱稱, g.`經紀人`,\n' +
      'COUNT(DISTINCT CONCAT(LEFT(ds.`日期`,10), ' + CUST_SQL + ')) AS 桌數,\n' +
      'SUM(ds.`業績`) AS 業績, ' + AMT_SQL + ' AS 總消費,\n' +
      'SUM(ds.`公關費用`) AS 公關費用,\n' +
      'COUNT(DISTINCT ' + CUST_SQL + ') AS 顧客數,\n' +
      'COUNT(DISTINCT ds.`幹部`) AS 幹部數,\n' +
      'MAX(LEFT(ds.`日期`,10)) AS 最後訂桌,\n' +
      'GROUP_CONCAT(DISTINCT ' + CUST_SQL + " SEPARATOR '、') AS 客戶列表\n" +
      'FROM daily_sales ds\n' +
      'LEFT JOIN gossip g ON ds.`公關訂桌` = g.`公關編號`\n' +
      'WHERE ' + HAS_G + ' AND ' + range + '\n' +
      'GROUP BY ds.`公關訂桌`, g.`姓名`, g.`暱稱`, g.`經紀人`\n' +
      'ORDER BY 業績 DESC';
    const [gossipRanking] = await pool.execute(sqlGossip, [s, e]);

    // 2b. 公關別 顧客重複率（不同來訪日 >= 2 的顧客佔比）
    const sqlGossipRepeat = 'SELECT t.`pr_no`, SUM(CASE WHEN t.`visits` >= 2 THEN 1 ELSE 0 END) AS `重複顧客` FROM (' +
      'SELECT ds.`公關訂桌` AS `pr_no`, ' + CUST_SQL + ' AS `cust`, COUNT(DISTINCT LEFT(ds.`日期`,10)) AS `visits` ' +
      'FROM daily_sales ds WHERE ' + HAS_G + ' AND ' + range +
      ' GROUP BY ds.`公關訂桌`, ' + CUST_SQL + ') t GROUP BY `pr_no`';
    const [repeatRows] = await pool.execute(sqlGossipRepeat, [s, e]);
    const repeatMap = {};
    repeatRows.forEach((r) => { repeatMap[r.pr_no] = Number(r.重複顧客); });
    gossipRanking.forEach((row) => {
      const cust = Number(row.顧客數) || 0;
      const rep = repeatMap[row.公關編號] || 0;
      row.重複率 = cust > 0 ? Math.round((rep / cust) * 1000) / 10 : 0;
    });

    // 3. Gossip by broker
    const sqlBroker = 'SELECT ' + "COALESCE(NULLIF(g.`經紀人`, ''), '無經紀人') AS 經紀人,\n" +
      'COUNT(DISTINCT ds.`公關訂桌`) AS 公關數,\n' +
      'COUNT(DISTINCT CONCAT(LEFT(ds.`日期`,10), ' + CUST_SQL + ')) AS 桌數,\n' +
      'SUM(ds.`業績`) AS 業績, SUM(ds.`公關費用`) AS 公關費用\n' +
      'FROM daily_sales ds\n' +
      'LEFT JOIN gossip g ON ds.`公關訂桌` = g.`公關編號`\n' +
      'WHERE ' + HAS_G + ' AND ' + range + '\n' +
      'GROUP BY 經紀人 ORDER BY 業績 DESC';
    const [gossipByBroker] = await pool.execute(sqlBroker, [s, e]);

    // 4. Self tables by 公關（cadres.等級='公關'：公關自訂）
    const sqlSelfCadre = 'SELECT ' + "COALESCE(NULLIF(TRIM(ds.`幹部`), ''), '未指定') AS 幹部,\n" +
      'COUNT(DISTINCT CONCAT(LEFT(ds.`日期`,10), ' + CUST_SQL + ')) AS 桌數,\n' +
      'SUM(ds.`業績`) AS 業績, ' + AMT_SQL + ' AS 總消費,\n' +
      'COUNT(DISTINCT ' + CUST_SQL + ') AS 顧客數,\n' +
      'GROUP_CONCAT(DISTINCT ' + CUST_SQL + " SEPARATOR '、') AS 客戶列表\n" +
      'FROM daily_sales ds\n' + CADRE_JOIN + '\n' +
      'WHERE ' + HAS_S + ' AND ' + range + '\n' +
      'GROUP BY 幹部 ORDER BY 業績 DESC';
    const [selfByCadre] = await pool.execute(sqlSelfCadre, [s, e]);

    // 5. Self top customers（公關自訂）
    const sqlSelfTop = 'SELECT ' + CUST_SQL + ' AS 客戶名,\n' +
      "COALESCE(NULLIF(TRIM(ds.`幹部`), ''), '未指定') AS 幹部,\n" +
      'COUNT(DISTINCT LEFT(ds.`日期`,10)) AS 訪次,\n' +
      'SUM(ds.`業績`) AS 業績, ' + AMT_SQL + ' AS 總消費\n' +
      'FROM daily_sales ds\n' + CADRE_JOIN + '\n' +
      'WHERE ' + HAS_S + ' AND ' + range + '\n' +
      'GROUP BY 客戶名, 幹部 ORDER BY 業績 DESC LIMIT 20';
    const [selfTopCustomers] = await pool.execute(sqlSelfTop, [s, e]);

    // 6. Daily trend
    const sqlDaily = 'SELECT LEFT(ds.`日期`,10) AS 日期,\n' +
      'COUNT(DISTINCT CASE WHEN ' + HAS_G + ' THEN ' + CUST_SQL + ' END) AS 公關桌數,\n' +
      'COUNT(DISTINCT CASE WHEN ' + HAS_S + ' THEN ' + CUST_SQL + ' END) AS 自訂桌數,\n' +
      'SUM(CASE WHEN ' + HAS_G + ' THEN ds.`業績` ELSE 0 END) AS 公關業績,\n' +
      'SUM(CASE WHEN ' + HAS_S + ' THEN ds.`業績` ELSE 0 END) AS 自訂業績\n' +
      'FROM daily_sales ds\n' + CADRE_JOIN + '\n' +
      'WHERE ' + SCOPE_WHERE + ' AND ' + range + '\n' +
      'GROUP BY 日期 ORDER BY 日期';
    const [daily] = await pool.execute(sqlDaily, [s, e]);

    // 7. Monthly comparison（多月份比較）
    const sqlMonthly = 'SELECT LEFT(ds.`日期`,7) AS 月份,\n' +
      'COUNT(DISTINCT CASE WHEN ' + HAS_G + ' THEN CONCAT(LEFT(ds.`日期`,10), ' + CUST_SQL + ') END) AS 公關桌數,\n' +
      'SUM(CASE WHEN ' + HAS_G + ' THEN ds.`業績` ELSE 0 END) AS 公關業績,\n' +
      'SUM(CASE WHEN ' + HAS_G + ' THEN ds.`公關費用` ELSE 0 END) AS 公關費用,\n' +
      'COUNT(DISTINCT CASE WHEN ' + HAS_S + ' THEN CONCAT(LEFT(ds.`日期`,10), ' + CUST_SQL + ') END) AS 自訂桌數,\n' +
      'SUM(CASE WHEN ' + HAS_S + ' THEN ds.`業績` ELSE 0 END) AS 自訂業績\n' +
      'FROM daily_sales ds\n' + CADRE_JOIN + '\n' +
      'WHERE ' + SCOPE_WHERE + ' AND ' + range + '\n' +
      'GROUP BY 月份 ORDER BY 月份';
    const [monthly] = await pool.execute(sqlMonthly, [s, e]);

    res.json({
      period: { start: s, end: e },
      gossip: { 紀錄數: g.紀錄數 || 0, 桌數: g.桌數 || 0, 業績: g.業績 || 0, 總消費: g.總消費 || 0, 公關費用: g.公關費用 || 0, 包廂費: g.包廂費 || 0, 顧客數: g.顧客數 || 0, 公關數: g.公關數 || 0, 桌數佔比: pct(g.桌數, totalTables), 業績佔比: pct(g.業績, totalPerf) },
      self: { 紀錄數: sf.紀錄數 || 0, 桌數: sf.桌數 || 0, 業績: sf.業績 || 0, 總消費: sf.總消費 || 0, 顧客數: sf.顧客數 || 0, 幹部數: sf.幹部數 || 0, 桌數佔比: pct(sf.桌數, totalTables), 業績佔比: pct(sf.業績, totalPerf) },
      total: { 桌數: totalTables, 業績: totalPerf },
      gossip_ranking: gossipRanking,
      gossip_by_broker: gossipByBroker,
      self_by_cadre: selfByCadre,
      self_top_customers: selfTopCustomers,
      daily,
      monthly,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/stats/gossip-self-details', async (req, res) => {
  try {
    const s = req.query.start || G_SELF_DEFAULT().s;
    const e = req.query.end || G_SELF_DEFAULT().e;
    const sqlDetails = 'SELECT LEFT(ds.`日期`,10) AS 日期, ' + CUST_SQL + ' AS 客戶名,\n' +
      "COALESCE(NULLIF(TRIM(ds.`幹部`), ''), '未指定') AS 幹部,\n" +
      "CASE WHEN " + HAS_G + " THEN '幹部訂桌' ELSE '自訂桌' END AS 類型,\n" +
      "COALESCE(NULLIF(g.`姓名`, ''), g.`暱稱`) AS 公關,\n" +
      'g.`經紀人`,\n' +
      AMT_SQL + ' AS 總消費,\n' +
      'SUM(ds.`業績`) AS 業績,\n' +
      'SUM(ds.`公關費用`) AS 公關費用,\n' +
      'SUM(ds.`包廂費`) AS 包廂費\n' +
      'FROM daily_sales ds\n' +
      'LEFT JOIN gossip g ON ds.`公關訂桌` = g.`公關編號`\n' +
      CADRE_JOIN + '\n' +
      'WHERE ' + SCOPE_WHERE + ' AND LEFT(ds.`日期`,10) BETWEEN ? AND ?\n' +
      'GROUP BY 日期, 客戶名, 幹部, ds.`公關訂桌`, g.`姓名`, g.`經紀人`\n' +
      'ORDER BY 日期 DESC';
    const [rows] = await pool.execute(sqlDetails, [s, e]);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ==================== TABLE ANALYSIS (警覺項目) ====================
app.get('/api/stats/table-analysis', async (req, res) => {
  try {
    const { start, end } = req.query;
    if (!start || !end) return res.status(400).json({ error: 'start/end required' });

    // Equal-length previous period
    const s = new Date(start);
    const e = new Date(end);
    const daysInclusive = Math.floor((e - s) / 86400000) + 1;
    const prevEnd = new Date(s.getTime() - 86400000);
    const prevStart = new Date(prevEnd.getTime() - (daysInclusive - 1) * 86400000);
    const iso = (d) => d.toISOString().slice(0, 10);
    const prevStartIso = iso(prevStart), prevEndIso = iso(prevEnd);
    const amt = 'SUM(ds.`現金` + ds.`信用` + ds.`簽帳` + ds.`其它`)';
    const cust = "COALESCE(NULLIF(TRIM(ds.`客戶名`), ''), '未知')";

    // Per-cadre totals, both periods
    const [cadresCurr] = await pool.execute(
      `SELECT ds.\`幹部\` as cadre, ${amt} as amount,
        COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as tables
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?
       GROUP BY ds.\`幹部\``, [start, end]);
    const [cadresPrev] = await pool.execute(
      `SELECT ds.\`幹部\` as cadre, ${amt} as amount,
        COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as tables
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?
       GROUP BY ds.\`幹部\``, [prevStartIso, prevEndIso]);

    const currMap = new Map(cadresCurr.map((r) => [r.cadre, r]));
    const prevMap = new Map(cadresPrev.map((r) => [r.cadre, r]));
    const allCadres = new Set([...currMap.keys(), ...prevMap.keys()]);

    const declining_cadres = [];
    for (const c of allCadres) {
      const prev = prevMap.get(c) || {};
      const curr = currMap.get(c) || {};
      const prevAmount = Number(prev.amount) || 0;
      const currAmount = Number(curr.amount) || 0;
      if (prevAmount > 0 && ((prevAmount - currAmount) / prevAmount) >= 0.3) {
        declining_cadres.push({
          cadre: c,
          prev_amount: prevAmount,
          curr_amount: currAmount,
          prev_tables: prev.tables || 0,
          curr_tables: curr.tables || 0,
        });
      }
    }
    declining_cadres.sort((a, b) => (b.prev_amount - b.curr_amount) - (a.prev_amount - a.curr_amount));

    // Churned customers: in prev period, absent in curr period (per cadre)
    const [custPrev] = await pool.execute(
      `SELECT ds.\`幹部\` as cadre, ${cust} as 客戶名, ${amt} as prev_a, MAX(LEFT(ds.\`日期\`, 10)) as last_visit
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?
       GROUP BY ds.\`幹部\`, ${cust}
       ORDER BY prev_a DESC
       LIMIT 500`, [prevStartIso, prevEndIso]);
    const [custCurr] = await pool.execute(
      `SELECT DISTINCT ds.\`幹部\` as cadre, ${cust} as 客戶名
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?`, [start, end]);
    const currCustSet = new Set(custCurr.map((r) => `${r.cadre}|${r.客戶名}`));
    const churned_customers = custPrev
      .filter((r) => r.客戶名 !== '未知' && !currCustSet.has(`${r.cadre}|${r.客戶名}`))
      .map((r) => ({ 客戶名: r.客戶名, cadre: r.cadre, prev_a: Number(r.prev_a) || 0, last_visit: r.last_visit }));

    // Top customers in current period
    const [topRaw] = await pool.execute(
      `SELECT ${cust} as 客戶名, ds.\`幹部\` as cadre,
        COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as 訪次,
        ${amt} as 金額
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?
       GROUP BY ds.\`幹部\`, ${cust}
       ORDER BY 金額 DESC
       LIMIT 20`, [start, end]);
    const top_customers = topRaw.filter((r) => r.客戶名 !== '未知');

    // Overview
    const ov = (rows, m) => Number(rows[0]?.[m] ?? 0) || 0;
    const [ovCurr] = await pool.execute(
      `SELECT ${amt} as total,
        COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as tables,
        COUNT(DISTINCT ${cust}) as customers
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?`, [start, end]);
    const [ovPrev] = await pool.execute(
      `SELECT ${amt} as total,
        COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as tables,
        COUNT(DISTINCT ${cust}) as customers
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?`, [prevStartIso, prevEndIso]);

    const overview = {
      curr_total: ov(ovCurr, 'total'),
      curr_tables: ov(ovCurr, 'tables'),
      curr_customers: ov(ovCurr, 'customers'),
      prev_total: ov(ovPrev, 'total'),
      prev_tables: ov(ovPrev, 'tables'),
      prev_customers: ov(ovPrev, 'customers'),
      growth: ov(ovPrev, 'total') > 0
        ? ((ov(ovCurr, 'total') - ov(ovPrev, 'total')) / ov(ovPrev, 'total')) * 100
        : 0,
    };

    // Monthly trend across start..end
    const [monthly_trend] = await pool.execute(
      `SELECT LEFT(ds.\`日期\`, 7) as 月份, ${amt} as 總消費,
        COUNT(DISTINCT CONCAT(LEFT(ds.\`日期\`, 10), ds.\`客戶名\`)) as 桌數
       FROM daily_sales ds WHERE LEFT(ds.\`日期\`, 10) BETWEEN ? AND ?
       GROUP BY LEFT(ds.\`日期\`, 7) ORDER BY 月份`, [start, end]);

    res.json({
      period: { start, end, prevStart: prevStartIso, prevEnd: prevEndIso },
      overview,
      declining_cadres,
      churned_customers,
      top_customers,
      monthly_trend,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/stats/summary', async (req, res) => {
  try {
    const { start, end } = req.query;
    let sql = 'SELECT SUM(業績) as total, SUM(現金) as cash, SUM(信用) as credit, SUM(簽帳) as sign, SUM(餐酒) as meal, SUM(包廂費) as room FROM daily_sales WHERE 1=1';
    const params = [];
    if (start) { sql += ' AND `日期` >= ?'; params.push(start); }
    if (end) { sql += ' AND `日期` <= ?'; params.push(end); }
    const [rows] = await pool.execute(sql, params);
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Company table statistics
app.get('/api/stats/company-table', async (req, res) => {
  try {
    const { month } = req.query;
    let sql = `SELECT
      MAX(LEFT(\`日期\`, 10)) as 日期,
      \`客戶名\`,
      MAX(\`房號\`) as 房號,
      SUM(\`現金\` + \`信用\` + \`簽帳\` + \`其它\`) as 總消費,
      MAX(\`備註\`) as 備註
      FROM daily_sales
      WHERE \`幹部\` = '公司桌'`;
    const params = [];
    if (month && month !== '全部') { sql += ' AND LEFT(\`日期\`, 7) = ?'; params.push(month); }
    sql += ' GROUP BY \`客戶名\` ORDER BY 總消費 DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/stats/company-table-details', async (req, res) => {
  try {
    const { customer } = req.query;
    const { month } = req.query;
    if (!customer) return res.status(400).json({ error: 'customer required (客戶名)' });
    let sql = `SELECT
      \`日期\`,
      \`房號\`,
      \`客戶名\`,
      SUM(\`現金\` + \`信用\` + \`簽帳\` + \`其它\`) as 總消費,
      MAX(\`備註\`) as 備註
      FROM daily_sales
      WHERE \`幹部\` = '公司桌' AND \`客戶名\` = ?`;
    const params = [customer];
    if (month && month !== '全部') { sql += ' AND LEFT(\`日期\`, 7) = ?'; params.push(month); }
    sql += ' GROUP BY \`日期\`, \`房號\`, \`客戶名\` ORDER BY \`日期\` DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Cadre performance report
app.get('/api/stats/cadre-performance', async (req, res) => {
  try {
    const { start, end } = req.query;
    let sql = `SELECT 
      cad.\`幹部編號\`, cad.\`姓名\`, cad.\`等級\`, cad.\`聯絡方式\`,
      COUNT(ds.\`營業編號\`) as 接待次數,
      SUM(ds.\`業績\`) as 總業績,
      SUM(ds.\`現金\`) as 現金,
      SUM(ds.\`信用\`) as 信用,
      SUM(ds.\`簽帳\`) as 簽帳,
      SUM(ds.\`餐酒\`) as 餐酒,
      SUM(ds.\`包廂費\`) as 包廂費,
      SUM(ds.\`公司吸收額\`) as 公司吸收額,
      SUM(ds.\`幹部吸收額\`) as 幹部吸收額,
      MAX(ds.\`日期\`) as 最近來客
      FROM daily_sales ds 
      LEFT JOIN cadres cad ON ds.\`幹部編號\` = cad.\`幹部編號\` 
      WHERE 1=1`;
    const params = [];
    if (start) { sql += ' AND ds.\`日期\` >= ?'; params.push(start); }
    if (end) { sql += ' AND ds.\`日期\` <= ?'; params.push(end); }
    sql += ' GROUP BY cad.\`幹部編號\` ORDER BY 總業績 DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Daily revenue summary
app.get('/api/stats/daily-summary', async (req, res) => {
  try {
    const { start, end } = req.query;
    let sql = `SELECT 
      \`日期\`,
      COUNT(*) as 筆數,
      SUM(業績) as 總業績,
      SUM(現金) as 現金,
      SUM(信用) as 信用,
      SUM(簽帳) as 簽帳,
      SUM(餐酒) as 餐酒,
      SUM(包廂費) as 包廂費
      FROM daily_sales WHERE 1=1`;
    const params = [];
    if (start) { sql += ' AND \`日期\` >= ?'; params.push(start); }
    if (end) { sql += ' AND \`日期\` <= ?'; params.push(end); }
    sql += ' GROUP BY \`日期\` ORDER BY \`日期\` DESC';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== USERS ====================
app.get('/api/users', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT `用戶編號`, `帳號`, `角色`, `顯示名稱`, `是否啟用`, `最後登入時間`, `建立時間` FROM users ORDER BY `建立時間` DESC'
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/users', authenticate, async (req, res) => {
  try {
    const { 帳號, username, 密碼, password, 角色, 顯示名稱, displayName, 是否啟用, enabled } = req.body;
    const acct = 帳號 || username;
    const pwd = 密碼 || password;
    const disp = 顯示名稱 || displayName;
    const role = 角色 || '管理員';
    const en = (typeof enabled === 'number') ? enabled : ((typeof enabled === 'string') ? (enabled === '1' || enabled === 'true' ? 1 : 0) : 1);
    const hash = bcrypt.hashSync(pwd, 10);
    const [result] = await pool.execute(
      'INSERT INTO users (`帳號`, `密碼`, `角色`, `顯示名稱`, `是否啟用`) VALUES (?, ?, ?, ?, ?)',
      [acct, hash, role, disp || acct, en]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/users/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { 帳號, username, 角色, 顯示名稱, displayName, 是否啟用, enabled, 密碼, password, new_password } = req.body;
    const fields = [];
    const params = [];
    if (username || 帳號) { fields.push('`帳號`=?'); params.push(username || 帳號); }
    if (new_password || 密碼) {
      const pwd = new_password || 密碼;
      fields.push('`密碼`=?'); params.push(bcrypt.hashSync(pwd, 10));
    }
    if (role || 角色) { fields.push('`角色`=?'); params.push(role || 角色); }
    if (displayName || 顯示名稱) { fields.push('`顯示名稱`=?'); params.push(displayName || 顯示名稱); }
    if (enabled !== undefined || 是否啟用 !== undefined) {
      const val = enabled !== undefined ? enabled : 是否啟用;
      fields.push('`是否啟用`=?'); params.push(Number(val));
    }
    if (fields.length) {
      fields.push('`最後登入時間`=NOW()');
      params.push(id);
      await pool.execute(`UPDATE users SET ${fields.join(', ')} WHERE \`用戶編號\`=?`, params);
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/users/:id', authenticate, async (req, res) => {
  try {
    if (req.user.id === req.params.id) return res.status(400).json({ error: '無法刪除自己的帳號' });
    await pool.execute('DELETE FROM users WHERE `用戶編號`=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== SETTINGS ====================
app.get('/api/settings', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM system_settings');
    const settings = {};
    rows.forEach(row => { settings[row.設定鍵] = row.設定值; });
    res.json(settings);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/settings', authenticate, async (req, res) => {
  try {
    const { settings } = req.body;
    for (const [key, value] of Object.entries(settings)) {
      await pool.execute(
        'INSERT INTO system_settings (`設定鍵`, `設定值`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `設定值`=?',
        [key, String(value), String(value)]
      );
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== CUSTOMER RELATIONS ====================
app.get('/api/customer-relations', async (req, res) => {
  try {
    const { start, end } = req.query;
    // Calculate date range: default to last 60 days if not specified
    const dateFilter = start ? `ds.\`日期\` >= '${start}'` : `ds.\`日期\` >= DATE_SUB(CURDATE(), INTERVAL 60 DAY)`;
    const dateFilterEnd = end ? `AND ds.\`日期\` <= '${end}'` : '';

    // Get cadre summary (only 一線)
    const [cadres] = await pool.execute(`SELECT cad.\`幹部編號\`, cad.\`姓名\`, cad.\`暱稱\`, COUNT(ds.\`營業編號\`) as 來訪次數, SUM(ds.\`人數\`) as 總人數 FROM daily_sales ds LEFT JOIN cadres cad ON ds.\`幹部\` = cad.\`姓名\` WHERE cad.\`等級\` = '一線' AND ${dateFilter} ${dateFilterEnd} GROUP BY cad.\`幹部編號\`, cad.\`姓名\`, cad.\`暱稱\` ORDER BY 來訪次數 DESC`);

    if (cadres.length === 0) {
      return res.json([]);
    }

    const cadreNames = cadres.map(c => c.姓名);
    const placeholders = cadreNames.map(() => '?').join(',');

    // Get all customers (min 3 visits in date range, last visit within 40 days)
    // JOIN customer_contacts to resolve null 客戶名 from 客戶編號
    const [customers] = await pool.execute(
      `SELECT ds.\`幹部\`,
        COALESCE(ds.\`客戶名\`, cc.\`客戶姓名\`) as 客戶名,
        COUNT(*) as 來訪次數, SUM(ds.\`人數\`) as 總人數,
        MAX(ds.\`日期\`) as 最後來訪, MAX(ds.\`公關訂桌\`) as 公關訂桌編號,
        MAX(g.\`姓名\`) as 公關訂桌
       FROM daily_sales ds
       LEFT JOIN customer_contacts cc ON ds.\`客戶編號\` = cc.\`客戶編號\`
       LEFT JOIN gossip g ON ds.\`公關訂桌\` = g.\`公關編號\`
       WHERE ds.\`幹部\` IN (${placeholders})
         AND ${dateFilter} ${dateFilterEnd}
       GROUP BY ds.\`幹部\`, COALESCE(ds.\`客戶名\`, cc.\`客戶姓名\`)
       HAVING COUNT(*) >= 3
         AND MAX(ds.\`日期\`) >= DATE_SUB(CURDATE(), INTERVAL 40 DAY)
       ORDER BY ds.\`幹部\`, 來訪次數 DESC`,
      cadreNames
    );

    // 同一客戶名若同時出現於 ≥2 位幹部下 → 視為無主客，整筆移出主客名單
    const nameByCadre = {};
    customers.forEach(c => {
      if (!nameByCadre[c.客戶名]) nameByCadre[c.客戶名] = new Set();
      nameByCadre[c.客戶名].add(c.幹部);
    });
    const sharedNames = new Set(Object.keys(nameByCadre).filter(n => nameByCadre[n].size >= 2));
    const ownedCustomers = customers.filter(c => !sharedNames.has(c.客戶名));

    // Calculate 來訪次數 from filtered customers (those meeting criteria)
    const cadreVisits = {};
    ownedCustomers.forEach(c => {
      cadreVisits[c.幹部] = (cadreVisits[c.幹部] || 0) + c.來訪次數;
    });

    // Build result with public relations name priority
    const result = cadres.map(cadre => ({
      幹部編號: cadre.幹部編號,
      幹部: cadre.姓名 || '未知',
      幹部暱稱: cadre.暱稱 || null,
      來訪次數: cadreVisits[cadre.姓名] || 0,
      客戶列表: ownedCustomers.filter(c => c.幹部 === cadre.姓名).map(c => ({
        ...c,
        公關訂桌: c.公關訂桌 || c.公關訂桌編號 || null
      }))
    }));

    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== INACTIVE CUSTOMERS ====================
app.get('/api/inactive-customers', async (req, res) => {
  try {
    // Get cadre list (only 一線)
    const [cadres] = await pool.execute("SELECT `幹部編號`, `姓名`, `暱稱` FROM cadres WHERE `等級` = '一線' ORDER BY `幹部編號`");

    if (cadres.length === 0) {
      return res.json([]);
    }

    const cadreNames = cadres.map(c => c.姓名);
    const placeholders = cadreNames.map(() => '?').join(',');

    // Get inactive customers grouped by cadre
    // Second section: last visit > 40 days ago
    // Limit to 33 customers per cadre (most recent)
    const [rows] = await pool.execute(
      `SELECT ds.\`幹部\`,
        COALESCE(ds.\`客戶名\`, cc.\`客戶姓名\`) as 客戶名,
        COUNT(*) as 來訪次數,
        MAX(ds.\`日期\`) as 最後來訪,
        MAX(ds.\`公關訂桌\`) as 公關訂桌編號,
        MAX(g.\`姓名\`) as 公關訂桌
       FROM daily_sales ds
       LEFT JOIN customer_contacts cc ON ds.\`客戶編號\` = cc.\`客戶編號\`
       LEFT JOIN gossip g ON ds.\`公關訂桌\` = g.\`公關編號\`
       WHERE ds.\`幹部\` IN (${placeholders})
       GROUP BY ds.\`幹部\`, COALESCE(ds.\`客戶名\`, cc.\`客戶姓名\`)
       HAVING MAX(ds.\`日期\`) < DATE_SUB(CURDATE(), INTERVAL 40 DAY)
          OR MAX(ds.\`日期\`) IS NULL
       ORDER BY ds.\`幹部\`, MAX(ds.\`日期\`) DESC`,
      cadreNames
    );

    // Limit to 33 customers per cadre
    const result = cadres.map(cadre => {
      const cadreRows = rows.filter(r => r.幹部 === cadre.姓名);
      return {
        幹部編號: cadre.幹部編號,
        幹部: cadre.姓名 || '未知',
        幹部暱稱: cadre.暱稱 || null,
        客戶列表: cadreRows.slice(0, 32).map(r => ({
          客戶名: r.客戶名,
          來訪次數: r.來訪次數,
          最後來訪: r.最後來訪,
          公關訂桌編號: r.公關訂桌編號,
          公關訂桌: r.公關訂桌 || null
        }))
      };
    }).filter(c => c.客戶列表.length > 0);

    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== BROKERS ====================
app.get('/api/brokers', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM brokers ORDER BY 經紀人編號');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/brokers', authenticate, async (req, res) => {
  try {
    const { 經紀人, 手機, 備註, 所屬公司 } = req.body;
    const [result] = await pool.execute(
      'INSERT INTO brokers (`經紀人`, `手機`, `備註`, `所屬公司`) VALUES (?, ?, ?, ?)',
      [經紀人 || null, 手機 || null, 備註 || null, 所屬公司 || null]
    );
    res.json({ 經紀人編號: result.insertId, 經紀人, 手機, 備註, 所屬公司 });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/brokers/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { 經紀人, 手機, 備註, 所屬公司 } = req.body;
    await pool.execute(
      'UPDATE brokers SET `經紀人`=?, `手機`=?, `備註`=?, `所屬公司`=? WHERE `經紀人編號`=?',
      [經紀人 || null, 手機 || null, 備註 || null, 所屬公司 || null, id]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/brokers/:id', authenticate, async (req, res) => {
  try {
    await pool.execute('DELETE FROM brokers WHERE `經紀人編號` = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== GOSSIP ====================
app.get('/api/gossip', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM gossip ORDER BY 公關編號');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/gossip', authenticate, async (req, res) => {
  try {
    const { 暱稱, 姓名, 經紀人, 公關費用, 手機, LINE_ID, 生日, 報到日期, 備註 } = req.body;
    const [result] = await pool.execute(
      'INSERT INTO gossip (`暱稱`, `姓名`, `經紀人`, `公關費用`, `手機`, `LINE_ID`, `生日`, `報到日期`, `備註`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [暱稱 || null, 姓名 || null, 經紀人 || null, 公關費用 || null, 手機 || null, LINE_ID || null, 生日 || null, 報到日期 || null, 備註 || null]
    );
    const [rows] = await pool.execute('SELECT * FROM gossip WHERE `公關編號` = ?', [result.insertId]);
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/gossip/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { 暱稱, 姓名, 經紀人, 公關費用, 手機, LINE_ID, 生日, 報到日期, 備註 } = req.body;
    await pool.execute(
      'UPDATE gossip SET `暱稱`=?, `姓名`=?, `經紀人`=?, `公關費用`=?, `手機`=?, `LINE_ID`=?, `生日`=?, `報到日期`=?, `備註`=? WHERE `公關編號`=?',
      [暱稱 || null, 姓名 || null, 經紀人 || null, 公關費用 || null, 手機 || null, LINE_ID || null, 生日 || null, 報到日期 || null, 備註 || null, id]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/gossip/:id', authenticate, async (req, res) => {
  try {
    await pool.execute('DELETE FROM gossip WHERE `公關編號` = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ==================== 小姐薪資（週薪表） ====================
app.get('/api/gossip-payrolls/weeks', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT `週期` FROM gossip_payrolls GROUP BY `週期` ORDER BY MAX(`週期起`) DESC');
    res.json(rows.map(r => r['週期']));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/gossip-payrolls/meta', async (req, res) => {
  try {
    const [ladies] = await pool.execute('SELECT DISTINCT `名子`, `小姐編號` FROM gossip_payrolls WHERE `名子` IS NOT NULL ORDER BY `名子`');
    const [brokers] = await pool.execute('SELECT DISTINCT `經紀人` FROM gossip_payrolls WHERE `經紀人` IS NOT NULL AND `經紀人` != "" ORDER BY `經紀人`');
    res.json({
      名子: [...new Set(ladies.map(r => r['名子']))],
      小姐編號: ladies,
      經紀人: brokers.map(r => r['經紀人'])
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/gossip-payrolls', async (req, res) => {
  try {
    const { 週期, 名子, 經紀人 } = req.query;
    let sql = 'SELECT * FROM gossip_payrolls WHERE 1=1';
    const params = [];
    if (週期) { sql += ' AND `週期` = ?'; params.push(週期); }
    if (名子) { sql += ' AND `名子` = ?'; params.push(名子); }
    if (經紀人) { sql += ' AND `經紀人` = ?'; params.push(經紀人); }
    sql += ' ORDER BY `週期起` DESC, `小姐編號`';
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/gossip-payrolls', authenticate, async (req, res) => {
  try {
    const b = req.body;
    const f = (k) => b[k] === undefined || b[k] === null || b[k] === '' ? null : b[k];
    const [result] = await pool.execute(
      `INSERT INTO gossip_payrolls
       (\`週期\`, \`週期起\`, \`週期止\`, \`小姐編號\`, \`名子\`, \`日保節拆\`, \`保薪天數\`, \`節拆天數\`, \`總節數\`,
        \`經紀人\`, \`經紀費\`, \`經紀費合計\`, \`保薪薪資\`, \`節拆薪資\`, \`應發薪資\`, \`帶檯費\`, \`清潔費\`, \`事假\`, \`遲到\`, \`訂桌\`, \`自補\`, \`備註加扣\`, \`檯費實發\`, \`備註\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [f('週期'), f('週期起'), f('週期止'), f('小姐編號'), b['名子'], f('日保節拆'), f('保薪天數'), f('節拆天數'), f('總節數'),
       f('經紀人'), f('經紀費'), f('經紀費合計'), f('保薪薪資'), f('節拆薪資'), f('應發薪資'), f('帶檯費'), f('清潔費'), f('事假'), f('遲到'),
       f('訂桌'), f('自補'), f('備註加扣'), f('檯費實發'), f('備註')]
    );
    const [rows] = await pool.execute('SELECT * FROM gossip_payrolls WHERE id = ?', [result.insertId]);
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/gossip-payrolls/:id', authenticate, async (req, res) => {
  try {
    const b = req.body;
    const f = (k) => b[k] === undefined ? null : (b[k] === '' ? null : b[k]);
    await pool.execute(
      `UPDATE gossip_payrolls SET
       \`週期\`=?, \`週期起\`=?, \`週期止\`=?, \`小姐編號\`=?, \`名子\`=?, \`日保節拆\`=?, \`保薪天數\`=?, \`節拆天數\`=?, \`總節數\`=?,
       \`經紀人\`=?, \`經紀費\`=?, \`經紀費合計\`=?, \`保薪薪資\`=?, \`節拆薪資\`=?, \`應發薪資\`=?, \`帶檯費\`=?, \`清潔費\`=?, \`事假\`=?, \`遲到\`=?,
       \`訂桌\`=?, \`自補\`=?, \`備註加扣\`=?, \`檯費實發\`=?, \`備註\`=? WHERE id=?`,
      [f('週期'), f('週期起'), f('週期止'), f('小姐編號'), b['名子'] || null, f('日保節拆'), f('保薪天數'), f('節拆天數'), f('總節數'),
       f('經紀人'), f('經紀費'), f('經紀費合計'), f('保薪薪資'), f('節拆薪資'), f('應發薪資'), f('帶檯費'), f('清潔費'), f('事假'), f('遲到'),
       f('訂桌'), f('自補'), f('備註加扣'), f('檯費實發'), f('備註'), req.params.id]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/gossip-payrolls/:id', authenticate, async (req, res) => {
  try {
    await pool.execute('DELETE FROM gossip_payrolls WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, '0.0.0.0', () => console.log(`🚀 KTV Backend running on port ${PORT}`));

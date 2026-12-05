import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { z } from 'zod/v4';

// Base URL of the KTV REST API (backend container on the compose network).
// Override with KTV_API env var if the deployment changes.
const API = process.env.KTV_API || 'http://backend:3001';

async function get(path, params = {}) {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  ).toString();
  const url = `${API}/api${path}${qs ? `?${qs}` : ''}`;
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return { error: `API ${res.status}: ${body.slice(0, 400)}` };
  }
  return await res.json();
}

// Wrap a JSON payload into an MCP text result
const jsonResult = (data, note = '') => ({
  content: [{ type: 'text', text: (note ? note + '\n\n' : '') + JSON.stringify(data, null, 2) }],
});

function buildServer() {
  const server = new McpServer({ name: 'ktv', version: '1.0.0' });
  const opt = z.string().optional().describe('Optional');

  const reg = (name, title, description, shape, handler) => {
    server.registerTool(
      name,
      { title, description, inputSchema: shape },
      async (args) => {
        try {
          const data = await handler(args || {});
          if (data && data.error) {
            return { content: [{ type: 'text', text: 'Error: ' + data.error }], isError: true };
          }
          return jsonResult(data);
        } catch (e) {
          return { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true };
        }
      }
    );
  };

  // ---- Stats ----
  reg('ktv_months', 'KTV 月份列表', '回傳有資料的月份（新→舊）。', {}, async () => get('/stats/months'));

  reg('ktv_summary', 'KTV 總消費彙總', '全店消費總額依支付方式分項。可選 start/end (YYYY-MM-DD) 限定期間。',
    { start: opt, end: opt }, async (a) => get('/stats/summary', a));

  reg('ktv_table_usage', 'KTV 自訂桌統計', '依公關統計自訂桌：次數/總消費/業績/客戶列表。month (YYYY-MM) 或 start/end，可加 level。',
    { month: opt, start: opt, end: opt, level: opt }, async (a) => get('/stats/table-usage', a));

  reg('ktv_cadre_table', 'KTV 幹桌統計', '依公關訂桌統計：紀錄數/總消費。month 或 start/end。',
    { month: opt, start: opt, end: opt, level: opt }, async (a) => get('/stats/cadre-table', a));

  reg('ktv_company_table', 'KTV 公司桌統計', '公司桌消費明細彙總。month 或 start/end。',
    { month: opt, start: opt, end: opt }, async (a) => get('/stats/company-table', a));

  reg('ktv_cadre_performance', 'KTV 幹部業績', '各幹部接待次數/總業績/支付方式。month 或 start/end。',
    { month: opt, start: opt, end: opt }, async (a) => get('/stats/cadre-performance', a));

  reg('ktv_daily_summary', 'KTV 每日消費彙總', '依日期彙整業績與支付方式。month 或 start/end。',
    { month: opt, start: opt, end: opt }, async (a) => get('/stats/daily-summary', a));

  reg('ktv_table_analysis', 'KTV 訂桌分析', '警覺項目：下滑幹部/流失客戶/建議動作。start 與 end 必填 (YYYY-MM-DD)。',
    { start: z.string().describe('起日 YYYY-MM-DD'), end: z.string().describe('止日 YYYY-MM-DD') },
    async (a) => get('/stats/table-analysis', { ...a }));

  // ---- Customer intelligence ----
  reg('ktv_customer_relations', 'KTV 主客名單', '一線幹部 60 天內單客戶來訪 3 次以上。可選 start/end。',
    { start: opt, end: opt }, async (a) => get('/customer-relations', a));

  reg('ktv_inactive_customers', 'KTV 無來訪客戶', '一線幹部 40 天無來訪的客戶。',
    {}, async () => get('/inactive-customers'));

  // ---- Master data ----
  reg('ktv_cadres', 'KTV 幹部主檔', '所有幹部（編號/姓名/等級/聯絡）。',
    {}, async () => get('/cadres'));

  reg('ktv_customers', 'KTV 客戶主檔', '所有客戶（編號/姓名/電話/LINE）。',
    {}, async () => get('/customers'));

  reg('ktv_customer_visits', 'KTV 客戶來訪紀錄', '單一客戶的來訪明細。id 為客戶編號。',
    { id: z.string().describe('客戶編號') }, async (a) => get(`/customers/${encodeURIComponent(a.id)}/visits`, {}));

  reg('ktv_daily_sales', 'KTV 每日營業記錄', '逐筆營業資料。可選 start/end/客户/幹部。',
    { start: opt, end: opt, cadre: opt, customer: opt }, async (a) => get('/daily-sales', a));

  reg('ktv_gossip', 'KTV 公關主檔', '所有公關（小姐）名單。',
    {}, async () => get('/gossip'));

  reg('ktv_gossip_payrolls', 'KTV 小姐週薪表', '公關（小姐）週薪薪資明細：保薪/節拆、節數、經紀費、扣款、檯費實發。可選 週期（如 1123~1129）、名子、經紀人。',
    { 週期: opt, 名子: opt, 經紀人: opt },
    async (a) => get('/gossip-payrolls', a));

  reg('ktv_brokers', 'KTV 經紀人主檔', '所有經紀人（含所屬公司/手機）。',
    {}, async () => get('/brokers'));

  return server;
}

// ---- Stateless HTTP transport (fresh server per request, SDK 1.32 pattern) ----
// DNS-rebinding protection: allow the public domain + local testing hosts.
// Extend via ALLOWED_HOSTS env var (comma-separated) if a new domain is added.
const DEFAULT_HOSTS = ['ktv.fakertw.com', 'localhost', '127.0.0.1', '[::1]'];
const allowedHosts = (process.env.ALLOWED_HOSTS
  ? process.env.ALLOWED_HOSTS.split(',').map((s) => s.trim()).filter(Boolean)
  : DEFAULT_HOSTS
).concat(['localhost', '127.0.0.1', '[::1]']);
const app = createMcpExpressApp({ host: '0.0.0.0', allowedHosts });

app.post('/mcp', async (req, res) => {
  const server = buildServer();
  try {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on('close', () => {
      transport.close();
      server.close();
    });
  } catch (error) {
    console.error('Error handling MCP request:', error);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
    }
  }
});

const notAllowed = (res) => {
  res.writeHead(405, { 'Content-Type': 'application/json' }).end(
    JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null })
  );
};
app.get('/mcp', (req, res) => notAllowed(res));
app.delete('/mcp', (req, res) => notAllowed(res));

const port = process.env.PORT || 3010;
app.listen(port, '0.0.0.0', () => console.log(`[ktv-mcp] listening on :${port} -> ${API}`));

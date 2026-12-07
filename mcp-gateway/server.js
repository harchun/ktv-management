// KTV MCP Gateway — authenticated read-only proxy in front of the existing
// stateless MCP server (ktv-mcp @ 127.0.0.1:3010).
//
// - Speaks standard MCP (JSON-RPC over streamable HTTP) so external MCP
//   clients (ChatGPT connector, mcp-remote, Claude, ...) can connect.
// - Adds: API-key auth, per-key rate limit, JSONL call/connection logging,
//   health endpoint.
// - Read-only by construction: only proxies tools/* and passthrough methods
//   to the upstream (which itself exposes 17 read-only tools). No DB access,
//   no write/delete/modify capability anywhere in this process.
// - Zero npm dependencies (Node 18+ global fetch).

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// ---- config (env vars; see .env) --------------------------------------
const PORT = Number(process.env.MCP_GW_PORT || 3011);
const HOST = process.env.MCP_GW_HOST || '127.0.0.1'; // bind locally; cloudflared fronts it
const UPSTREAM = process.env.MCP_UPSTREAM || 'http://127.0.0.1:3010/mcp';
const API_KEYS = new Set((process.env.MCP_API_KEYS || '').split(',').map((s) => s.trim()).filter(Boolean));
const RATE_MAX = Number(process.env.MCP_RATE_MAX || 200); // req / window per key
const RATE_WINDOW_MS = Number(process.env.MCP_RATE_WINDOW_MS || 60_000);
const LOG_DIR = process.env.MCP_LOG_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), 'logs');
const MAX_BODY = 100 * 1024;

fs.mkdirSync(LOG_DIR, { recursive: true });

// ---- logging (JSONL, daily file) ---------------------------------------
const logLine = (obj) => {
  try {
    const f = path.join(LOG_DIR, `gateway-${new Date().toISOString().slice(0, 10)}.jsonl`);
    fs.appendFileSync(f, JSON.stringify({ ts: new Date().toISOString(), ...obj }) + '\n');
  } catch { /* logging must never break requests */ }
};

// ---- per-key sliding-window rate limit ----------------------------------
const rate = new Map(); // key -> { counts: number[] }
const allowed = (id) => {
  const now = Date.now();
  let rec = rate.get(id);
  if (!rec) { rec = { counts: [] }; rate.set(id, rec); }
  rec.counts = rec.counts.filter((t) => now - t < RATE_WINDOW_MS);
  if (rec.counts.length >= RATE_MAX) return false;
  rec.counts.push(now);
  return true;
};

// ---- upstream helpers ----------------------------------------------------
const upstreamFetch = async (body, id) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const r = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await r.text();
    // upstream replies SSE (event:/data:) or plain JSON
    const dataLines = text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
    let json = null;
    for (const l of dataLines) { try { json = JSON.parse(l); } catch { /* keep looking */ } }
    if (json === null) { try { json = JSON.parse(text); } catch { json = null; } }
    return { status: r.status, json };
  } finally { clearTimeout(t); }
};

// ---- auth ----------------------------------------------------------------
const timingSafeEq = (a, b) => {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
};
const extractKey = (req) => {
  const h = req.headers['authorization'] || '';
  if (h.startsWith('Bearer ') && h.slice(7).trim()) return h.slice(7).trim();
  const xk = String(req.headers['x-api-key'] || '').trim();
  if (xk) return xk;
  return null;
};
const authOk = (key) => API_KEYS.size > 0 && [...API_KEYS].some((k) => k.length === key.length && timingSafeEq(k, key));

// ---- response helpers ------------------------------------------------------
const sse = (res, req, code, payload) => {
  const wantsSse = String(req.headers['accept'] || '').includes('text/event-stream');
  const json = JSON.stringify(payload);
  const body = wantsSse ? `event: message\ndata: ${json}\n\n` : json;
  res.writeHead(code, { 'Content-Type': wantsSse ? 'text/event-stream' : 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
};

// ---- JSON-RPC dispatch -----------------------------------------------------
const handleRpc = async (res, req, rpc, keyId, t0) => {
  const { id, method, params } = rpc;
  const tool = method === 'tools/call' ? (params && params.name) || null : null;

  if (method === 'initialize') {
    // answered locally; report gateway identity, pass through protocol version
    const pv = (params && params.protocolVersion) || '2025-03-26';
    sse(res, req, 200, { jsonrpc: '2.0', id, result: {
      protocolVersion: pv,
      capabilities: { tools: {} },
      serverInfo: { name: 'ktv-mcp-gateway', version: '1.0.0' },
      instructions: '唯讀 KTV 營運資料（日月星辰酒店）。先叫 ktv_months 看有資料的月份，再用 start/end 或 month 查詢。',
    } });
    logLine({ key: keyId.slice(0, 6) + '…', method, ok: true, ms: Date.now() - t0 });
    return;
  }

  if (String(method).startsWith('notifications/')) {
    res.writeHead(202, {});
    res.end();
    logLine({ key: keyId.slice(0, 6) + '…', method, ok: true, ms: Date.now() - t0 });
    return;
  }

  // everything else (tools/list, tools/call, ping, resources/*, prompts/*)
  // is proxied verbatim to the read-only upstream.
  const { status, json } = await upstreamFetch(rpc, id);
  const ok = status === 200 && !json.error;
  sse(res, req, status === 200 ? 200 : status, json || { jsonrpc: '2.0', id, error: { code: -32603, message: 'upstream unreachable' } });
  logLine({ key: keyId.slice(0, 6) + '…', method, tool, ok, up: status, ms: Date.now() - t0 });
};

// ---- HTTP server -----------------------------------------------------------
const server = http.createServer(async (req, res) => {
  const t0 = Date.now();
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?';

  if (req.method === 'GET') {
    if (req.url === '/health') {
      let up = false;
      try {
        const { status } = await upstreamFetch({ jsonrpc: '2.0', id: 0, method: 'ping' });
        up = status === 200;
      } catch { up = false; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, upstream: up, uptime_s: Math.round(process.uptime()), keys: API_KEYS.size, rate_max: RATE_MAX }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST, GET' });
    res.end(JSON.stringify({ error: 'method not allowed' }));
    return;
  }

  if (!API_KEYS.size) {
    logLine({ key: 'NOKEYS', ip, method: req.url, ok: false, err: 'no API keys configured' });
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'gateway has no API keys configured' }));
    return;
  }

  const key = extractKey(req);
  if (!key || !authOk(key)) {
    logLine({ key: key ? key.slice(0, 6) + '…' : 'none', ip, method: 'POST /mcp', ok: false, err: 'unauthorized' });
    sse(res, req, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'unauthorized: missing or invalid API key (send Authorization: Bearer <key> or X-Api-Key: <key>)' } });
    return;
  }
  const keyId = key;
  if (!allowed(keyId)) {
    logLine({ key: keyId.slice(0, 6) + '…', ip, method: 'POST /mcp', ok: false, err: 'rate limited' });
    sse(res, req, 429, { jsonrpc: '2.0', id: null, error: { code: -32002, message: 'rate limit exceeded, retry later' } });
    return;
  }

  let body = '';
  req.on('data', (c) => {
    body += c;
    if (body.length > MAX_BODY) { req.destroy(); }
  });
  await new Promise((r) => req.on('end', r));
  if (!body) {
    sse(res, req, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'empty body' } });
    return;
  }
  let rpc;
  try { rpc = JSON.parse(body); } catch {
    sse(res, req, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'invalid JSON' } });
    return;
  }
  try {
    await handleRpc(res, req, rpc, keyId, t0);
  } catch (e) {
    logLine({ key: keyId.slice(0, 6) + '…', method: rpc.method, ok: false, err: String(e) });
    sse(res, req, 502, { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32603, message: 'upstream error: ' + e.message } });
  }
});

server.listen(PORT, HOST, () => {
  logLine({ event: 'start', port: PORT, upstream: UPSTREAM, keys: API_KEYS.size });
  console.log(`ktv-mcp-gateway listening on ${HOST}:${PORT} -> ${UPSTREAM} (keys=${API_KEYS.size})`);
});

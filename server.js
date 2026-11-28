// Vaachak backend: serves the web app and gets transcripts through MCP.
//
//   browser --POST /api/transcribe--> this backend --MCP tools/call--> Vaachak MCP server --> Wispr Flow API
//
// The MCP server (mcp/server.js) is the only part that talks to Wispr Flow and
// holds WISPR_API_KEY. By default it runs inside this process at /mcp; set
// MCP_SERVER_URL to use one running somewhere else. No other AI service is used.
// Zero npm dependencies (Node 20.12+).

import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendJson, readJsonBody } from './lib/http.js';
import { createMcpServer, createHttpHandler } from './mcp/server.js';
import { createMcpClient, McpToolError } from './mcp/client.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* no .env file: use real environment variables */ }

const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY_BYTES = 12 * 1024 * 1024; // 60 s of 16 kHz WAV is ~2.6 MB as base64
const PUBLIC_DIR = path.join(ROOT, 'public');

// ---------- MCP ----------

// With no MCP_SERVER_URL, this process also hosts the MCP server at /mcp.
const REMOTE_MCP_URL = (process.env.MCP_SERVER_URL || '').trim();
const HOST_MCP_SERVER = !REMOTE_MCP_URL;
// Bearer token for the MCP server. Without MCP_AUTH_TOKEN a random one is made
// at startup, so only this process can use its own /mcp endpoint.
const CONFIGURED_MCP_TOKEN = (process.env.MCP_AUTH_TOKEN || '').trim();
const MCP_AUTH_TOKEN = CONFIGURED_MCP_TOKEN || randomBytes(32).toString('hex');

const handleMcp = HOST_MCP_SERVER
  ? createHttpHandler(createMcpServer(), { authToken: MCP_AUTH_TOKEN, maxBodyBytes: MAX_BODY_BYTES })
  : null;

const mcpClient = createMcpClient({
  url: REMOTE_MCP_URL || `http://127.0.0.1:${PORT}/mcp`,
  authToken: MCP_AUTH_TOKEN,
});

const UNREACHABLE = 'The speech service (MCP server) cannot be reached. Please try again later.';

async function speechServiceStatus() {
  try {
    const status = await mcpClient.callTool('speech_service_status', {}, { timeoutMs: 5000 });
    return { ready: Boolean(status.ready), message: status.message || '' };
  } catch (err) {
    console.error('[mcp status]', err.message);
    return { ready: false, message: UNREACHABLE };
  }
}

// ---------- HTTP ----------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// A small per-IP limit so an exposed server cannot burn through the Wispr quota.
const hits = new Map();
function rateLimited(ip, limit = 40, windowMs = 60_000) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > limit;
}

// The browser sends { audio, language }. The MCP tool checks both and calls Wispr Flow.
async function handleTranscribe(req, res) {
  if (rateLimited(req.socket.remoteAddress || 'unknown')) {
    return sendJson(res, 429, { error: 'Too many recordings in a minute. Please wait a moment.' });
  }

  let body;
  try { body = await readJsonBody(req, MAX_BODY_BYTES); }
  catch (err) { return sendJson(res, err.status || 400, { error: err.status === 413 ? 'Recording is too large.' : err.message }); }

  const { audio, language } = body || {};
  try {
    const result = await mcpClient.callTool('transcribe_reading', { audio_base64: audio, language }, { timeoutMs: 60000 });
    sendJson(res, 200, {
      text: typeof result.text === 'string' ? result.text : '',
      detectedLanguage: result.detected_language || language,
      processingMs: result.processing_ms ?? null,
    });
  } catch (err) {
    if (err instanceof McpToolError) return sendJson(res, 502, { error: err.message });
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    console.error('[transcribe]', timedOut ? 'timeout' : err.message);
    sendJson(res, 502, { error: timedOut ? 'The speech service took too long. Please try again.' : UNREACHABLE });
  }
}

async function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Forbidden' });
  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'microphone=(self)');

  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/api/health' && req.method === 'GET') {
    const status = await speechServiceStatus();
    return sendJson(res, 200, { ok: true, speechServiceReady: status.ready, speechServiceMessage: status.message });
  }
  if (pathname === '/mcp' && handleMcp) return handleMcp(req, res);
  if (pathname === '/api/transcribe') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
    return handleTranscribe(req, res);
  }
  if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' });
  return serveStatic(req, res);
});

server.listen(PORT, async () => {
  console.log(`Vaachak running at http://localhost:${PORT}`);
  if (HOST_MCP_SERVER) {
    console.log(`MCP server at http://localhost:${PORT}/mcp (${CONFIGURED_MCP_TOKEN
      ? 'other MCP clients can connect with MCP_AUTH_TOKEN'
      : 'private to this process: set MCP_AUTH_TOKEN to let other MCP clients connect'})`);
  } else {
    console.log(`Using the MCP server at ${REMOTE_MCP_URL}`);
    if (!CONFIGURED_MCP_TOKEN) console.warn('MCP_AUTH_TOKEN is not set: the remote MCP server will reject requests.');
  }
  const status = await speechServiceStatus();
  if (!status.ready) console.warn(`Speech service not ready: ${status.message}`);
});

// Vaachak backend: serves the web app and forwards audio to the Wispr Flow API.
// The Wispr API key stays here on the server and is never sent to the browser.
// No other AI service is used. Zero npm dependencies (Node 20.12+).

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

try { process.loadEnvFile(); } catch { /* no .env file: use real environment variables */ }

const PORT = Number(process.env.PORT) || 3000;
const WISPR_API_KEY = (process.env.WISPR_API_KEY || '').trim();
const WISPR_BASE = process.env.WISPR_API_BASE || 'https://platform-api.wisprflow.ai/api/v1/dash';
const LANGUAGES = new Set(['hi', 'te', 'en']);
const MAX_BODY_BYTES = 12 * 1024 * 1024; // 60 s of 16 kHz WAV is ~2.6 MB as base64
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');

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

// ---------- Wispr Flow ----------

// /client_api expects a short-lived client token (JWT). An org key ("fl-...") is
// exchanged for one via /generate_access_token; the token is cached until it expires.
let cachedToken = null; // { token, expiresAt }

async function getClientToken(forceRefresh = false) {
  if (!WISPR_API_KEY.startsWith('fl-')) return WISPR_API_KEY; // already a client token
  if (!forceRefresh && cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.token;

  const res = await fetch(`${WISPR_BASE}/generate_access_token`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WISPR_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: 'vaachak-server', duration_secs: 3600 }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new WisprError(res.status, `Could not get a Wispr access token (${res.status}): ${data.detail || 'check WISPR_API_KEY'}`);
  }
  const lifetimeMs = (Number(data.expires_in) || 3600) * 1000;
  cachedToken = { token: data.access_token, expiresAt: Date.now() + lifetimeMs - 60_000 };
  return cachedToken.token;
}

class WisprError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Sends only the audio and the language code. No passage text, dictionary
// words or other hints are sent, so the transcript reflects what the child said.
async function transcribe(audioBase64, language) {
  const body = JSON.stringify({
    audio: audioBase64,
    language: [language],
    context: { app: { name: 'Vaachak', type: 'other' }, dictionary_context: [] },
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getClientToken(attempt > 0);
    const res = await fetch(`${WISPR_BASE}/client_api`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(45000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return {
        text: typeof data.text === 'string' ? data.text : '',
        detectedLanguage: data.detected_language || language,
        processingMs: data.total_time ?? null,
      };
    }
    // An expired or revoked token: fetch a fresh one and retry once.
    if (res.status === 401 && attempt === 0 && WISPR_API_KEY.startsWith('fl-')) continue;
    throw new WisprError(res.status, `Wispr Flow error (${res.status}): ${data.detail || res.statusText}`);
  }
  throw new WisprError(401, 'Wispr Flow rejected the access token.');
}

// ---------- HTTP helpers ----------

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Recording is too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Invalid JSON body.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

// A small per-IP limit so an exposed server cannot burn through the Wispr quota.
const hits = new Map();
function rateLimited(ip, limit = 40, windowMs = 60_000) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > limit;
}

async function handleTranscribe(req, res) {
  if (!WISPR_API_KEY) {
    return sendJson(res, 503, { error: 'The speech service is not set up. Add WISPR_API_KEY to the .env file on the server.' });
  }
  if (rateLimited(req.socket.remoteAddress || 'unknown')) {
    return sendJson(res, 429, { error: 'Too many recordings in a minute. Please wait a moment.' });
  }

  let body;
  try { body = await readJsonBody(req); }
  catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }

  const { audio, language } = body || {};
  if (!LANGUAGES.has(language)) return sendJson(res, 400, { error: 'language must be one of hi, te, en.' });
  if (typeof audio !== 'string' || audio.length < 1000 || !audio.startsWith('UklGR') || !/^[A-Za-z0-9+/]+=*$/.test(audio)) {
    return sendJson(res, 400, { error: 'audio must be a base64-encoded 16 kHz WAV file.' });
  }

  try {
    const result = await transcribe(audio, language);
    sendJson(res, 200, result);
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    console.error('[transcribe]', timedOut ? 'timeout' : err.message);
    sendJson(res, 502, { error: timedOut ? 'The speech service took too long. Please try again.' : err.message });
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
    return sendJson(res, 200, { ok: true, speechServiceReady: Boolean(WISPR_API_KEY) });
  }
  if (pathname === '/api/transcribe') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
    return handleTranscribe(req, res);
  }
  if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed' });
  return serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log(`Vaachak running at http://localhost:${PORT}`);
  if (!WISPR_API_KEY) console.warn('WISPR_API_KEY is not set: recordings cannot be transcribed until you add it to .env');
});

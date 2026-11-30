// Vaachak backend for `npm start` (on Vercel, ./api/ is used instead):
// serves the web app and transcribes recordings with Groq Whisper.
//
//   browser --POST /api/transcribe--> this backend --> Groq API (Whisper)
//
// Only this backend holds GROQ_API_KEY. No other AI service is used.
// Zero npm dependencies (Node 20.12+).

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendJson, readJsonBody } from './lib/http.js';
import * as api from './lib/api.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* no .env file: use real environment variables */ }

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(ROOT, 'public');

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

async function handleTranscribe(req, res) {
  if (api.rateLimited(req.socket.remoteAddress || 'unknown')) {
    return sendJson(res, 429, { error: 'Too many recordings in a minute. Please wait a moment.' });
  }

  let body;
  try { body = await readJsonBody(req, api.MAX_BODY_BYTES); }
  catch (err) { return sendJson(res, err.status || 400, { error: err.status === 413 ? 'Recording is too large.' : err.message }); }

  const { status, body: reply } = await api.transcribe(body);
  sendJson(res, status, reply);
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
    const { status, body } = api.health();
    return sendJson(res, status, body);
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
  const status = api.speechServiceStatus();
  if (!status.ready) console.warn(`Speech service not ready: ${status.message}`);
});

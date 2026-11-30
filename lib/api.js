// The web app's two API routes, /api/health and /api/transcribe, written once
// and used by both hosts: the Node server (../server.js) and the Vercel
// functions (../api/). Each takes an MCP `callTool` and returns
// { status, body } for the host to send as JSON.

import { McpToolError } from '../mcp/client.js';

// 60 s of 16 kHz WAV is ~2.6 MB as base64. (Vercel caps request bodies at 4.5 MB.)
export const MAX_BODY_BYTES = 12 * 1024 * 1024;
const UNREACHABLE = 'The speech service (MCP server) cannot be reached. Please try again later.';

export async function speechServiceStatus(callTool) {
  try {
    const status = await callTool('speech_service_status', {}, { timeoutMs: 5000 });
    return { ready: Boolean(status.ready), message: status.message || '' };
  } catch (err) {
    console.error('[mcp status]', err.message);
    return { ready: false, message: UNREACHABLE };
  }
}

export async function health(callTool) {
  const status = await speechServiceStatus(callTool);
  return { status: 200, body: { ok: true, speechServiceReady: status.ready, speechServiceMessage: status.message } };
}

// A small per-IP limit so an exposed server cannot burn through the Groq quota.
// On serverless hosts each instance keeps its own count, so it is only a rough limit there.
const hits = new Map();
export function rateLimited(ip, limit = 40, windowMs = 60_000) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > limit;
}

/** The browser sends { audio, language }. The MCP tool checks both and calls Groq. */
export async function transcribe(callTool, body) {
  const { audio, language } = body || {};
  try {
    const result = await callTool('transcribe_reading', { audio_base64: audio, language }, { timeoutMs: 60000 });
    return {
      status: 200,
      body: {
        text: typeof result.text === 'string' ? result.text : '',
        detectedLanguage: result.detected_language || language,
        processingMs: result.processing_ms ?? null,
      },
    };
  } catch (err) {
    if (err instanceof McpToolError) return { status: 502, body: { error: err.message } };
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    console.error('[transcribe]', timedOut ? 'timeout' : err.message);
    return { status: 502, body: { error: timedOut ? 'The speech service took too long. Please try again.' : UNREACHABLE } };
  }
}

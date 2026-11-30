// The web app's two API routes, /api/health and /api/transcribe, written once
// and used by both hosts: the Node server (../server.js) and the Vercel
// functions (../api/). Each returns { status, body } for the host to send as JSON.
// Speech-to-text is Groq Whisper (./groq.js); no other AI service is used.

import * as groq from './groq.js';

// 60 s of 16 kHz WAV is ~2.6 MB as base64. (Vercel caps request bodies at 4.5 MB.)
export const MAX_BODY_BYTES = 12 * 1024 * 1024;
const LANGUAGES = ['hi', 'te', 'en'];
const NOT_SET_UP = "The speech service is not set up. Add GROQ_API_KEY to the server's environment (the .env file, or Environment Variables in Vercel) and restart or redeploy it.";

export function speechServiceStatus() {
  const ready = groq.isConfigured();
  return { ready, message: ready ? 'Groq speech-to-text is set up.' : NOT_SET_UP };
}

export function health() {
  const status = speechServiceStatus();
  return { status: 200, body: { ok: true, speechServiceReady: status.ready, speechServiceMessage: status.message } };
}

// A small per-IP limit so an exposed server cannot burn through the Groq quota.
// On Vercel each function instance keeps its own count, so it is only a rough limit there.
const hits = new Map();
export function rateLimited(ip, limit = 40, windowMs = 60_000) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > limit;
}

function recordingProblem(audio, language) {
  if (!LANGUAGES.includes(language)) return 'language must be one of hi, te, en.';
  if (typeof audio !== 'string' || audio.length < 1000 || !audio.startsWith('UklGR') || !/^[A-Za-z0-9+/]+=*$/.test(audio)) {
    return 'The recording must be a base64-encoded 16 kHz WAV file.';
  }
  return null;
}

/**
 * The browser sends { audio, language }. Only the audio and language go to
 * Groq, never the passage text, so the transcript shows what the child said.
 */
export async function transcribe(body) {
  const { audio, language } = body || {};
  const problem = recordingProblem(audio, language);
  if (problem) return { status: 400, body: { error: problem } };
  if (!groq.isConfigured()) return { status: 503, body: { error: NOT_SET_UP } };
  try {
    const r = await groq.transcribe(audio, language);
    return { status: 200, body: { text: r.text, detectedLanguage: r.detectedLanguage, processingMs: r.processingMs ?? null } };
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    console.error('[transcribe]', timedOut ? 'timeout' : err.message);
    if (timedOut) return { status: 504, body: { error: 'The speech service took too long. Please try again.' } };
    if (err instanceof groq.GroqError) return { status: 502, body: { error: err.message } };
    return { status: 502, body: { error: 'The speech service cannot be reached. Please try again later.' } };
  }
}

// Groq speech-to-text (hosted Whisper): the only AI service Vaachak uses.
// Only the Vaachak MCP server (mcp/server.js) calls this file. The web app
// reaches it through MCP, and the API key never leaves the MCP server.
// Settings are read when used (not at import), so .env can be loaded first.
//
// API: POST https://api.groq.com/openai/v1/audio/transcriptions (multipart form)

const DEFAULT_BASE = 'https://api.groq.com/openai/v1';
const DEFAULT_MODEL = 'whisper-large-v3'; // most accurate Groq Whisper model for Hindi and Telugu
const apiKey = () => (process.env.GROQ_API_KEY || '').trim();
const apiBase = () => (process.env.GROQ_API_BASE || DEFAULT_BASE).replace(/\/+$/, '');
const model = () => (process.env.GROQ_STT_MODEL || '').trim() || DEFAULT_MODEL;

export class GroqError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function isConfigured() {
  return Boolean(apiKey());
}

/**
 * Turns a base64 16 kHz WAV recording into text.
 * Sends only the audio and the language code. No prompt, passage text or other
 * hints are sent, so the transcript reflects what the child said.
 */
export async function transcribe(audioBase64, language) {
  const form = new FormData();
  form.append('file', new Blob([Buffer.from(audioBase64, 'base64')], { type: 'audio/wav' }), 'reading.wav');
  form.append('model', model());
  form.append('language', language); // ISO-639-1: hi, te, en
  form.append('response_format', 'json');
  form.append('temperature', '0');

  const started = Date.now();
  const res = await fetch(`${apiBase()}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey()}` },
    body: form,
    signal: AbortSignal.timeout(45000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.error?.message || res.statusText;
    if (res.status === 401) throw new GroqError(401, 'Groq rejected the API key. Check GROQ_API_KEY.');
    if (res.status === 429) throw new GroqError(429, 'The speech service is busy (Groq rate limit). Please try again in a minute.');
    throw new GroqError(res.status, `Groq error (${res.status}): ${detail}`);
  }
  return {
    text: typeof data.text === 'string' ? data.text.trim() : '',
    detectedLanguage: language,
    processingMs: Date.now() - started,
  };
}

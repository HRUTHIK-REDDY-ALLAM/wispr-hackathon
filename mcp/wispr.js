// Wispr Flow Voice Interface API: the only speech-to-text service Vaachak uses.
// Only the Vaachak MCP server (mcp/server.js) calls this file. The web app
// reaches it through MCP, and the API key never leaves the MCP server.
// Settings are read when used (not at import), so .env can be loaded first.

const DEFAULT_BASE = 'https://platform-api.wisprflow.ai/api/v1/dash';
const apiKey = () => (process.env.WISPR_API_KEY || '').trim();
const apiBase = () => process.env.WISPR_API_BASE || DEFAULT_BASE;

export class WisprError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function isConfigured() {
  return Boolean(apiKey());
}

// /client_api expects a short-lived client token (JWT). An org key ("fl-...") is
// exchanged for one via /generate_access_token; the token is cached until it expires.
let cachedToken = null; // { token, expiresAt }

async function getClientToken(forceRefresh = false) {
  const key = apiKey();
  if (!key.startsWith('fl-')) return key; // already a client token
  if (!forceRefresh && cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.token;

  const res = await fetch(`${apiBase()}/generate_access_token`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: 'vaachak-mcp', duration_secs: 3600 }),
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

/**
 * Turns a base64 16 kHz WAV recording into text.
 * Sends only the audio and the language code. No passage text, dictionary
 * words or other hints are sent, so the transcript reflects what the child said.
 */
export async function transcribe(audioBase64, language) {
  const body = JSON.stringify({
    audio: audioBase64,
    language: [language],
    context: { app: { name: 'Vaachak', type: 'other' }, dictionary_context: [] },
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getClientToken(attempt > 0);
    const res = await fetch(`${apiBase()}/client_api`, {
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
    if (res.status === 401 && attempt === 0 && apiKey().startsWith('fl-')) continue;
    throw new WisprError(res.status, `Wispr Flow error (${res.status}): ${data.detail || res.statusText}`);
  }
  throw new WisprError(401, 'Wispr Flow rejected the access token.');
}

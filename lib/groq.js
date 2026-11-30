// Groq speech-to-text (hosted Whisper): the only AI service Vaachak uses.
// Only the backend (lib/api.js, used by server.js and the Vercel functions)
// calls this file, so the API key never reaches the browser.
// Settings are read when used (not at import), so .env can be loaded first.
//
// API: POST https://api.groq.com/openai/v1/audio/transcriptions (multipart form)

const DEFAULT_BASE = 'https://api.groq.com/openai/v1';
const DEFAULT_MODEL = 'whisper-large-v3'; // most accurate Groq Whisper model for Hindi and Telugu
const PLACEHOLDER_KEY = 'gsk_your-key-here'; // the value in .env.example: treated as "not set"
const apiKey = () => {
  const key = (process.env.GROQ_API_KEY || '').trim();
  return key === PLACEHOLDER_KEY ? '' : key;
};
const apiBase = () => (process.env.GROQ_API_BASE || DEFAULT_BASE).replace(/\/+$/, '');
const model = () => (process.env.GROQ_STT_MODEL || '').trim() || DEFAULT_MODEL;

// Whisper often writes Hindi in Urdu (Arabic) script or in Roman letters, and
// Telugu in Roman letters, even when told the language. A short neutral
// sentence in the right script, sent as the prompt, steers it to that script.
// It is NOT the passage: no passage words are ever sent.
const SCRIPT_PROMPT = {
  hi: 'नमस्ते। यह बच्चे की आवाज़ है, जो हिंदी पढ़ रहा है।',
  te: 'నమస్కారం. ఇది తెలుగు చదువుతున్న పిల్లల గొంతు.',
};

const SCRIPT = {
  hi: /[ऀ-ॿ]/u, // Devanagari
  te: /[ఀ-౿]/u, // Telugu
  en: /[A-Za-z]/u,
};

export class GroqError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function isConfigured() {
  return Boolean(apiKey());
}

/** Share of letters in `text` that are in the expected script for `language` (1 when there are no letters). */
export function scriptShare(text, language) {
  const letters = [...String(text)].filter((c) => /\p{L}/u.test(c));
  if (!letters.length) return 1;
  return letters.filter((c) => SCRIPT[language].test(c)).length / letters.length;
}

// Whisper "hears" words in silence and noise (often "धन्यवाद", "Thank you",
// "subscribe" or the prompt itself). Segments it is unsure contain speech are dropped.
function keepSegment(seg) {
  if (seg.no_speech_prob > 0.6 && seg.avg_logprob < -0.7) return false;
  if (seg.compression_ratio > 2.6) return false; // a stuck repeating loop
  return true;
}

function cleanText(data, language) {
  let text = Array.isArray(data.segments)
    ? data.segments.filter(keepSegment).map((s) => s.text).join(' ')
    : (typeof data.text === 'string' ? data.text : '');
  const prompt = SCRIPT_PROMPT[language];
  if (prompt) text = text.split(prompt).join(' '); // prompt echoed back during silence
  return text.replace(/\s+/g, ' ').trim();
}

async function requestTranscript(audio, language, { temperature }) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'reading.wav');
  form.append('model', model());
  form.append('language', language); // ISO-639-1: hi, te, en
  form.append('response_format', 'verbose_json');
  form.append('temperature', String(temperature));
  if (SCRIPT_PROMPT[language]) form.append('prompt', SCRIPT_PROMPT[language]);

  const res = await fetch(`${apiBase()}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey()}` },
    body: form,
    signal: AbortSignal.timeout(45000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new GroqError(401, 'Groq rejected the API key. Check GROQ_API_KEY.');
    if (res.status === 429) throw new GroqError(429, 'The speech service is busy (Groq rate limit). Please try again in a minute.');
    throw new GroqError(res.status, `Groq error (${res.status}): ${data.error?.message || res.statusText}`);
  }
  return cleanText(data, language);
}

/**
 * Turns a base64 16 kHz WAV recording into text.
 * Sends only the audio, the language code and a neutral script prompt. No
 * passage text is sent, so the transcript reflects what the child said.
 */
export async function transcribe(audioBase64, language) {
  const audio = Buffer.from(audioBase64, 'base64');
  const started = Date.now();

  let text = await requestTranscript(audio, language, { temperature: 0 });
  if (scriptShare(text, language) < 0.6) {
    // Wrong script (e.g. Hindi in Urdu letters): every word would be marked
    // wrong. Try once more with a little sampling, which usually fixes it.
    text = await requestTranscript(audio, language, { temperature: 0.2 });
    if (scriptShare(text, language) < 0.6) {
      const name = { hi: 'Hindi', te: 'Telugu', en: 'English' }[language];
      throw new GroqError(422, `The speech was not recognised as ${name}. Please record again, a little closer to the phone.`);
    }
  }
  return { text, detectedLanguage: language, processingMs: Date.now() - started };
}

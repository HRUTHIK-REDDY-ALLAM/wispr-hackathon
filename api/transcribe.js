// Vercel function: POST /api/transcribe. Turns a recording into text with Groq Whisper.
import { MAX_BODY_BYTES, rateLimited, transcribe } from '../lib/api.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request) {
  const ip = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (rateLimited(ip)) return json(429, { error: 'Too many recordings in a minute. Please wait a moment.' });

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return json(413, { error: 'Recording is too large.' });
  let body;
  try { body = JSON.parse(text); } catch { return json(400, { error: 'Invalid JSON body.' }); }

  const { status, body: reply } = await transcribe(body);
  return json(status, reply);
}

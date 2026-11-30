// Vercel function: POST /api/transcribe. Turns a recording into text with Groq, through MCP.
import { rateLimited, transcribe } from '../lib/api.js';
import { callTool, json, readJson, clientIp } from '../lib/serverless.js';

export async function POST(request) {
  if (rateLimited(clientIp(request))) {
    return json(429, { error: 'Too many recordings in a minute. Please wait a moment.' });
  }
  const { body, error } = await readJson(request);
  if (error) return error;
  const { status, body: reply } = await transcribe(callTool, body);
  return json(status, reply);
}

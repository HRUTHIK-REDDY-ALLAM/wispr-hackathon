// Vercel function: GET /api/health. Says whether Groq speech-to-text is set up.
import { health } from '../lib/api.js';
import { callTool, json } from '../lib/serverless.js';

export async function GET() {
  const { status, body } = await health(callTool);
  return json(status, body);
}

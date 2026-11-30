// Vercel function: GET /api/health. Says whether Groq speech-to-text is set up.
import { health } from '../lib/api.js';

export function GET() {
  const { status, body } = health();
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

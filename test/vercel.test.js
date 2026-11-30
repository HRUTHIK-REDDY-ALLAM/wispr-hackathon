// Vercel function tests (api/health.js, api/transcribe.js) against a local fake of the Groq API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { GET } from '../api/health.js';
import { POST } from '../api/transcribe.js';

const WAV = `UklGR${'A'.repeat(2000)}`; // passes the format check
let groqCalls = 0;
let server;

before(async () => {
  server = http.createServer((req, res) => {
    groqCalls++;
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ text: 'ఒక ఊరిలో', segments: [{ text: ' ఒక ఊరిలో', avg_logprob: -0.2, no_speech_prob: 0.01, compression_ratio: 1.2 }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.GROQ_API_BASE = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

const post = (body) => POST(new Request('http://x/api/transcribe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
}));

test('health says when GROQ_API_KEY is missing, and that it is ready once set', async () => {
  delete process.env.GROQ_API_KEY;
  let data = await GET().json();
  assert.equal(data.speechServiceReady, false);
  assert.match(data.speechServiceMessage, /GROQ_API_KEY/);
  assert.doesNotMatch(data.speechServiceMessage, /wispr|mcp/i);

  process.env.GROQ_API_KEY = 'gsk_test';
  data = await GET().json();
  assert.equal(data.speechServiceReady, true);
});

test('transcribe sends the recording to Groq and returns the text', async () => {
  process.env.GROQ_API_KEY = 'gsk_test';
  const res = await post({ audio: WAV, language: 'te' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.text, 'ఒక ఊరిలో');
  assert.equal(data.detectedLanguage, 'te');
});

test('transcribe says the service is not set up when GROQ_API_KEY is missing', async () => {
  delete process.env.GROQ_API_KEY;
  const res = await post({ audio: WAV, language: 'hi' });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /GROQ_API_KEY/);
  process.env.GROQ_API_KEY = 'gsk_test';
});

test('transcribe rejects bad input without calling Groq', async () => {
  const before = groqCalls;
  let res = await post('{not json');
  assert.equal(res.status, 400);
  res = await post({ audio: 'x', language: 'hi' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /WAV/);
  res = await post({ audio: WAV, language: 'fr' });
  assert.equal(res.status, 400);
  assert.equal(groqCalls, before);
});

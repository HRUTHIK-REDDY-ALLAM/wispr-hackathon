// Vercel function tests (api/health.js, api/transcribe.js) against a local fake of the Groq API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const WAV = `UklGR${'A'.repeat(2000)}`; // passes the format check
let server;
let GET;
let POST;

before(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ text: 'ఒక ఊరిలో', segments: [{ text: ' ఒక ఊరిలో', avg_logprob: -0.2, no_speech_prob: 0.01, compression_ratio: 1.2 }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.GROQ_API_BASE = `http://127.0.0.1:${server.address().port}`;
  delete process.env.MCP_SERVER_URL;
  ({ GET } = await import('../api/health.js'));
  ({ POST } = await import('../api/transcribe.js'));
});
after(() => new Promise((r) => server.close(r)));

const post = (body) => POST(new Request('http://x/api/transcribe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
}));

test('health says when GROQ_API_KEY is missing, and that it is ready once set', async () => {
  delete process.env.GROQ_API_KEY;
  let res = await GET();
  let data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.speechServiceReady, false);
  assert.match(data.speechServiceMessage, /GROQ_API_KEY/);
  assert.doesNotMatch(data.speechServiceMessage, /wispr/i);

  process.env.GROQ_API_KEY = 'gsk_test';
  res = await GET();
  data = await res.json();
  assert.equal(data.speechServiceReady, true);
});

test('transcribe returns the text through the in-process MCP server', async () => {
  process.env.GROQ_API_KEY = 'gsk_test';
  const res = await post({ audio: WAV, language: 'te' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.text, 'ఒక ఊరిలో');
  assert.equal(data.detectedLanguage, 'te');
});

test('transcribe rejects bad input with a message for the teacher', async () => {
  let res = await post('{not json');
  assert.equal(res.status, 400);
  res = await post({ audio: 'x', language: 'hi' });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /WAV/);
});

// Groq module tests against a local fake of the Groq API (no network, no key).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { transcribe, scriptShare } from '../mcp/groq.js';

const WAV = Buffer.from('RIFF0000WAVEfmt ').toString('base64');
let replies = []; // queued fake responses, one per request
const seen = [];  // form fields of each request
let server;

before(async () => {
  server = http.createServer(async (req, res) => {
    const form = await new Request('http://x', { method: 'POST', headers: req.headers, body: req, duplex: 'half' }).formData();
    seen.push(Object.fromEntries([...form.keys()].filter((k) => k !== 'file').map((k) => [k, form.get(k)])));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(replies.shift()));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.GROQ_API_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.GROQ_API_KEY = 'gsk_test';
});
after(() => new Promise((r) => server.close(r)));

const seg = (text, extra = {}) => ({ text, avg_logprob: -0.2, no_speech_prob: 0.01, compression_ratio: 1.2, ...extra });

test('scriptShare measures how much of the text is in the expected script', () => {
  assert.equal(scriptShare('राम घर गया', 'hi'), 1);
  assert.equal(scriptShare('رام گھر گیا', 'hi'), 0); // Urdu script
  assert.equal(scriptShare('ram ghar gaya', 'hi'), 0); // Roman letters
  assert.equal(scriptShare('రాము ఇంటికి వెళ్ళాడు', 'te'), 1);
  assert.equal(scriptShare('', 'te'), 1);
});

test('Hindi: sends the language and a Devanagari script prompt, never the passage', async () => {
  seen.length = 0;
  replies = [{ text: 'राम घर गया', segments: [seg(' राम घर गया')] }];
  const r = await transcribe(WAV, 'hi');
  assert.equal(r.text, 'राम घर गया');
  assert.equal(seen[0].language, 'hi');
  assert.equal(seen[0].response_format, 'verbose_json');
  assert.equal(seen[0].temperature, '0');
  assert.ok(scriptShare(seen[0].prompt, 'hi') === 1, 'prompt is in Devanagari');
});

test('English: no prompt is sent', async () => {
  seen.length = 0;
  replies = [{ text: 'a cat', segments: [seg('a cat')] }];
  await transcribe(WAV, 'en');
  assert.equal(seen[0].prompt, undefined);
});

test('Hindi in Urdu script is retried, and the Devanagari retry is used', async () => {
  seen.length = 0;
  replies = [
    { text: 'رام گھر گیا', segments: [seg('رام گھر گیا')] },
    { text: 'राम घर गया', segments: [seg('राम घर गया')] },
  ];
  const r = await transcribe(WAV, 'hi');
  assert.equal(r.text, 'राम घर गया');
  assert.equal(seen.length, 2);
  assert.equal(seen[1].temperature, '0.2');
});

test('wrong script twice gives a clear error instead of a wrong score', async () => {
  replies = [{ text: 'ramu intiki', segments: [seg('ramu intiki')] }, { text: 'ramu intiki', segments: [seg('ramu intiki')] }];
  await assert.rejects(transcribe(WAV, 'te'), /not recognised as Telugu/);
});

test('segments heard in silence, loops and the echoed prompt are dropped', async () => {
  replies = [{
    text: '...',
    segments: [
      seg(' नमस्ते। यह बच्चे की आवाज़ है, जो हिंदी पढ़ रहा है। राम घर गया।'),
      seg(' धन्यवाद', { no_speech_prob: 0.9, avg_logprob: -1.2 }),
      seg(' गया गया गया गया गया गया', { compression_ratio: 3.4 }),
    ],
  }];
  const r = await transcribe(WAV, 'hi');
  assert.equal(r.text, 'राम घर गया।');
});

// MCP server and client tests. Wispr Flow is replaced by a fake, so no network
// calls or API key are needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createMcpServer, createHttpHandler } from '../mcp/server.js';
import { createMcpClient, McpToolError } from '../mcp/client.js';

const TOKEN = 'test-token';
const WAV = `UklGR${'A'.repeat(2000)}`; // passes the format check
const calls = [];

const mcp = createMcpServer({
  isConfigured: () => true,
  transcribe: async (audio, language) => {
    calls.push({ audio, language });
    if (language === 'en') throw new Error('Wispr Flow error (500): boom');
    return { text: 'नमस्ते बच्चो', detectedLanguage: language, processingMs: 12 };
  },
});

let server;
let url;
before(async () => {
  const handle = createHttpHandler(mcp, { authToken: TOKEN, maxBodyBytes: 1024 * 1024 });
  server = http.createServer((req, res) => handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/mcp`;
});
after(() => new Promise((r) => server.close(r)));

const rpc = (method, params, id = 1) => mcp.handleMessage({ jsonrpc: '2.0', id, method, params });

test('initialize negotiates the protocol version and offers tools', async () => {
  const { result } = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(result.protocolVersion, '2025-03-26');
  assert.ok(result.capabilities.tools);
  assert.equal(result.serverInfo.name, 'vaachak-wispr');

  const unknown = await rpc('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(unknown.result.protocolVersion, '2025-06-18');
});

test('tools/list describes transcribe_reading and speech_service_status', async () => {
  const { result } = await rpc('tools/list');
  const names = result.tools.map((t) => t.name).sort();
  assert.deepEqual(names, ['speech_service_status', 'transcribe_reading']);
  const t = result.tools.find((x) => x.name === 'transcribe_reading');
  assert.deepEqual(t.inputSchema.required, ['audio_base64', 'language']);
  assert.deepEqual(t.inputSchema.properties.language.enum, ['hi', 'te', 'en']);
});

test('JSON-RPC errors: unknown method, unknown tool, batches; notifications get no reply', async () => {
  assert.equal((await rpc('nope')).error.code, -32601);
  assert.equal((await rpc('tools/call', { name: 'nope', arguments: {} })).error.code, -32602);
  assert.equal((await mcp.handleMessage([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).error.code, -32600);
  assert.equal(await mcp.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.deepEqual((await rpc('ping')).result, {});
});

test('transcribe_reading rejects bad input as a tool error, without calling Wispr', async () => {
  const before = calls.length;
  const badLang = await rpc('tools/call', { name: 'transcribe_reading', arguments: { audio_base64: WAV, language: 'fr' } });
  assert.equal(badLang.result.isError, true);
  assert.match(badLang.result.content[0].text, /language/);
  const badAudio = await rpc('tools/call', { name: 'transcribe_reading', arguments: { audio_base64: 'abc', language: 'hi' } });
  assert.equal(badAudio.result.isError, true);
  assert.equal(calls.length, before);
});

test('transcribe_reading reports a missing API key', async () => {
  const unset = createMcpServer({ isConfigured: () => false, transcribe: async () => assert.fail('should not call') });
  const r = await unset.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'transcribe_reading', arguments: { audio_base64: WAV, language: 'hi' } } });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /WISPR_API_KEY/);
});

test('HTTP transport requires the bearer token and POST', async () => {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
  const headers = { 'Content-Type': 'application/json' };
  assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers: { ...headers, Authorization: 'Bearer wrong' }, body })).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` } })).status, 405);
  const okRes = await fetch(url, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${TOKEN}` }, body });
  assert.equal(okRes.status, 200);
  assert.deepEqual((await okRes.json()).result, {});
  const note = await fetch(url, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
  assert.equal(note.status, 202);
});

test('client -> HTTP -> server: transcribe_reading returns the transcript', async () => {
  const client = createMcpClient({ url, authToken: TOKEN });
  const status = await client.callTool('speech_service_status');
  assert.equal(status.ready, true);

  const result = await client.callTool('transcribe_reading', { audio_base64: WAV, language: 'hi' });
  assert.deepEqual(result, { text: 'नमस्ते बच्चो', detected_language: 'hi', processing_ms: 12 });
  assert.deepEqual(calls.at(-1), { audio: WAV, language: 'hi' });
});

test('client turns tool errors into McpToolError with the user-facing message', async () => {
  const client = createMcpClient({ url, authToken: TOKEN });
  await assert.rejects(client.callTool('transcribe_reading', { audio_base64: WAV, language: 'en' }), (err) => {
    assert.ok(err instanceof McpToolError);
    assert.match(err.message, /boom/);
    return true;
  });
  await assert.rejects(client.callTool('transcribe_reading', { audio_base64: 'x', language: 'hi' }), McpToolError);
});

test('client with the wrong token fails clearly', async () => {
  const client = createMcpClient({ url, authToken: 'wrong' });
  await assert.rejects(client.callTool('speech_service_status'), /401/);
});

test('client reads replies sent as a server-sent event stream and keeps the session id', async () => {
  const seen = [];
  const sse = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const msg = JSON.parse(Buffer.concat(chunks).toString());
    seen.push({ method: msg.method, session: req.headers['mcp-session-id'] });
    const reply = await mcp.handleMessage(msg);
    if (!reply) { res.writeHead(202); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Mcp-Session-Id': 'abc' });
    res.end(`event: message\ndata: ${JSON.stringify(reply)}\n\n`);
  });
  await new Promise((r) => sse.listen(0, '127.0.0.1', r));
  try {
    const client = createMcpClient({ url: `http://127.0.0.1:${sse.address().port}/` });
    const result = await client.callTool('transcribe_reading', { audio_base64: WAV, language: 'te' });
    assert.equal(result.text, 'नमस्ते बच्चो');
    assert.deepEqual(seen.map((s) => s.method), ['initialize', 'notifications/initialized', 'tools/call']);
    assert.equal(seen.at(-1).session, 'abc');
  } finally {
    await new Promise((r) => sse.close(r));
  }
});

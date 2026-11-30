// Vaachak MCP server: offers Groq speech-to-text (Whisper) as MCP tools, so the
// Vaachak web app (or any MCP client, such as Claude or an IDE) can turn a
// child's reading into text without ever holding the Groq API key.
//
// MCP is JSON-RPC 2.0. This is a small hand-written server (no SDK) with two transports:
//   - Streamable HTTP: createHttpHandler(), mounted at POST /mcp by ../server.js
//   - stdio:           ./stdio.js, for clients that start a local process

import { timingSafeEqual } from 'node:crypto';
import * as groq from './groq.js';
import { sendJson, readJsonBody } from '../lib/http.js';

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const LANGUAGES = ['hi', 'te', 'en'];
const SERVER_INFO = { name: 'vaachak-speech', title: 'Vaachak speech-to-text (Groq Whisper)', version: '2.0.0' };

const TOOLS = [
  {
    name: 'transcribe_reading',
    title: 'Transcribe a child reading aloud',
    description:
      'Turns a recording of a child reading aloud into text with Groq speech-to-text (Whisper). '
      + 'Send only the audio and its language. Do not send the passage text: the transcript must show what the child actually said.',
    inputSchema: {
      type: 'object',
      properties: {
        audio_base64: { type: 'string', description: 'The recording as a base64-encoded 16 kHz mono 16-bit PCM WAV file.' },
        language: { type: 'string', enum: LANGUAGES, description: 'Language of the reading: hi (Hindi), te (Telugu) or en (English).' },
      },
      required: ['audio_base64', 'language'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What the speech model heard.' },
        detected_language: { type: 'string' },
        processing_ms: { type: ['number', 'null'] },
      },
      required: ['text'],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'speech_service_status',
    title: 'Check the speech service',
    description: 'Says whether Groq speech-to-text is set up on this server, so recordings can be transcribed.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: { ready: { type: 'boolean' }, message: { type: 'string' } },
      required: ['ready', 'message'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
export const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const toolResult = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
const toolError = (message) => ({ content: [{ type: 'text', text: message }], isError: true });

function recordingProblem(args) {
  if (!args || typeof args !== 'object') return 'arguments must be an object.';
  if (!LANGUAGES.includes(args.language)) return 'language must be one of hi, te, en.';
  const audio = args.audio_base64;
  if (typeof audio !== 'string' || audio.length < 1000 || !audio.startsWith('UklGR') || !/^[A-Za-z0-9+/]+=*$/.test(audio)) {
    return 'audio must be a base64-encoded 16 kHz WAV file.';
  }
  return null;
}

/**
 * Creates the transport-independent MCP server. `transcribe` and `isConfigured`
 * default to the real Groq API and can be replaced in tests.
 */
export function createMcpServer({ transcribe = groq.transcribe, isConfigured = groq.isConfigured } = {}) {
  async function callTool(name, args) {
    if (name === 'speech_service_status') {
      const ready = isConfigured();
      return toolResult({
        ready,
        message: ready
          ? 'Groq speech-to-text is set up.'
          : "The speech service is not set up. Add GROQ_API_KEY to the server's environment (the .env file, or Environment Variables in Vercel) and restart or redeploy it.",
      });
    }

    // transcribe_reading
    const problem = recordingProblem(args);
    if (problem) return toolError(problem);
    if (!isConfigured()) {
      return toolError("The speech service is not set up. Add GROQ_API_KEY to the server's environment (the .env file, or Environment Variables in Vercel).");
    }
    try {
      const r = await transcribe(args.audio_base64, args.language);
      return toolResult({ text: r.text, detected_language: r.detectedLanguage, processing_ms: r.processingMs ?? null });
    } catch (err) {
      const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
      console.error('[mcp transcribe_reading]', timedOut ? 'timeout' : err.message); // stderr: safe for stdio
      return toolError(timedOut ? 'The speech service took too long. Please try again.' : err.message);
    }
  }

  /** Handles one JSON-RPC message. Returns the reply, or null when none is due (notifications, responses). */
  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0') {
      return rpcError(msg?.id ?? null, -32600, 'Invalid Request (JSON-RPC batches are not supported).');
    }
    if (typeof msg.method !== 'string') return null; // a response to us: this server sends no requests
    if (!('id' in msg)) return null; // notification, e.g. notifications/initialized

    const { id, method } = msg;
    const params = msg.params || {};
    try {
      switch (method) {
        case 'initialize': {
          const asked = params.protocolVersion;
          return ok(id, {
            protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(asked) ? asked : SUPPORTED_PROTOCOL_VERSIONS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions:
              'Use transcribe_reading to turn a recording of a child reading aloud into text. '
              + 'Send only the audio and language, never the passage text.',
          });
        }
        case 'ping':
          return ok(id, {});
        case 'tools/list':
          return ok(id, { tools: TOOLS });
        case 'tools/call': {
          if (!TOOLS.some((t) => t.name === params.name)) return rpcError(id, -32602, `Unknown tool: ${params.name}`);
          return ok(id, await callTool(params.name, params.arguments ?? {}));
        }
        default:
          return rpcError(id, -32601, `Method not found: ${method}`);
      }
    } catch (err) {
      console.error('[mcp]', err);
      return rpcError(id, -32603, 'Internal error');
    }
  }

  return { handleMessage };
}

function sameSecret(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Streamable HTTP transport (stateless: no sessions, no server-sent streams).
 * Every request must carry `Authorization: Bearer <authToken>`.
 */
export function createHttpHandler(mcp, { authToken, maxBodyBytes }) {
  if (!authToken) throw new Error('createHttpHandler needs an authToken.');
  const expected = `Bearer ${authToken}`;

  return async function handleMcpHttp(req, res) {
    if (!sameSecret(req.headers.authorization || '', expected)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      return sendJson(res, 401, { error: 'Unauthorized: send Authorization: Bearer <MCP_AUTH_TOKEN>.' });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'Use POST. This MCP server does not open server-sent event streams.' });
    }
    const version = req.headers['mcp-protocol-version'];
    if (version && !SUPPORTED_PROTOCOL_VERSIONS.includes(version)) {
      return sendJson(res, 400, rpcError(null, -32600, `Unsupported MCP-Protocol-Version: ${version}`));
    }

    let msg;
    try { msg = await readJsonBody(req, maxBodyBytes); }
    catch (err) { return sendJson(res, err.status || 400, rpcError(null, -32700, err.message)); }

    const reply = await mcp.handleMessage(msg);
    if (!reply) { res.writeHead(202); return res.end(); }
    return sendJson(res, 200, reply);
  };
}

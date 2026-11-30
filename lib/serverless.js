// Shared setup for the Vercel functions in ../api/.
//
// A serverless function cannot run a long-lived server or call an MCP endpoint
// inside itself, so by default each function hosts the Vaachak MCP server
// in-process and talks to it with MCP JSON-RPC messages (no HTTP). Set
// MCP_SERVER_URL (and MCP_AUTH_TOKEN) to use an MCP server running elsewhere.
// GROQ_API_KEY comes from the Vercel project's environment variables.

import { createMcpServer } from '../mcp/server.js';
import { createMcpClient, createInProcessMcpClient } from '../mcp/client.js';
import { MAX_BODY_BYTES } from './api.js';

const remoteUrl = (process.env.MCP_SERVER_URL || '').trim();
const client = remoteUrl
  ? createMcpClient({ url: remoteUrl, authToken: (process.env.MCP_AUTH_TOKEN || '').trim() })
  : createInProcessMcpClient(createMcpServer());

export const callTool = (name, args, opts) => client.callTool(name, args, opts);

export function json(status, body) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

/** Reads a JSON body. Returns { body } or { error: Response }. */
export async function readJson(request) {
  const declared = Number(request.headers.get('content-length')) || 0;
  if (declared > MAX_BODY_BYTES) return { error: json(413, { error: 'Recording is too large.' }) };
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return { error: json(413, { error: 'Recording is too large.' }) };
  try { return { body: JSON.parse(text) }; } catch { return { error: json(400, { error: 'Invalid JSON body.' }) }; }
}

export const clientIp = (request) => (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();

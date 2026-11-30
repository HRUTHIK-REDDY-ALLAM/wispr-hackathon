// Small MCP client (Streamable HTTP transport, no SDK). The Vaachak web backend
// uses it to call the Vaachak MCP server's tools instead of calling Groq
// itself. It works with the stateless server in ./server.js and with servers
// that use sessions (Mcp-Session-Id) or answer with a server-sent event stream.

/** The tool ran but reported an error (`isError: true`). Its message is meant for the user. */
export class McpToolError extends Error {}

class SessionExpired extends Error {}

const PROTOCOL_VERSION = '2025-06-18';

export function createMcpClient({ url, authToken, clientInfo = { name: 'vaachak-web', version: '1.1.0' } }) {
  let session = null; // { id: string | null, protocolVersion: string }
  let connecting = null;
  let nextId = 1;

  function post(message, timeoutMs) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    if (session) {
      headers['MCP-Protocol-Version'] = session.protocolVersion;
      if (session.id) headers['Mcp-Session-Id'] = session.id;
    }
    return fetch(url, { method: 'POST', headers, body: JSON.stringify(message), signal: AbortSignal.timeout(timeoutMs) });
  }

  async function readReply(res, id) {
    if (!(res.headers.get('content-type') || '').includes('text/event-stream')) return res.json();
    // The server closes the stream once it has sent the response to our request.
    for (const event of (await res.text()).split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (!data) continue;
      const msg = JSON.parse(data);
      if (msg.id === id && ('result' in msg || 'error' in msg)) return msg;
    }
    throw new Error('The MCP server closed the stream without answering.');
  }

  async function request(method, params, timeoutMs) {
    const id = nextId++;
    const res = await post({ jsonrpc: '2.0', id, method, params }, timeoutMs);
    if (res.status === 404 && session?.id) { session = null; throw new SessionExpired(); }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(`MCP server error (${res.status}): ${body.error?.message || body.error || res.statusText}`);
    }
    const reply = await readReply(res, id);
    if (reply.error) throw new Error(`MCP error ${reply.error.code}: ${reply.error.message}`);
    return { result: reply.result, res };
  }

  async function connect() {
    const { result, res } = await request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo,
    }, 15000);
    session = { id: res.headers.get('mcp-session-id'), protocolVersion: result.protocolVersion };
    const done = await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, 15000);
    await done.body?.cancel();
  }

  async function ensureConnected() {
    if (session) return;
    connecting ??= connect().finally(() => { connecting = null; });
    await connecting;
  }

  /** Calls a tool and returns its structured result. Throws McpToolError when the tool reports an error. */
  async function callTool(name, args = {}, { timeoutMs = 60000 } = {}) {
    for (let attempt = 0; ; attempt++) {
      await ensureConnected();
      let result;
      try {
        ({ result } = await request('tools/call', { name, arguments: args }, timeoutMs));
      } catch (err) {
        if (err instanceof SessionExpired && attempt === 0) continue; // server forgot our session: start a new one
        throw err;
      }
      return toolOutput(name, result);
    }
  }

  return { callTool };
}

/** Turns a tools/call result into the tool's structured output, or throws McpToolError. */
function toolOutput(name, result) {
  const text = (result.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  if (result.isError) throw new McpToolError(text || `The ${name} tool failed.`);
  if (result.structuredContent) return result.structuredContent;
  try { return JSON.parse(text); } catch { return { text }; }
}

/**
 * MCP client for a server in the same process (from createMcpServer). It sends
 * the same JSON-RPC messages, without HTTP. Used on serverless hosts such as
 * Vercel, where a function cannot call an MCP endpoint inside itself.
 */
export function createInProcessMcpClient(mcp) {
  let nextId = 1;
  async function callTool(name, args = {}, { timeoutMs = 60000 } = {}) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('The MCP tool call timed out.'), { name: 'TimeoutError' })), timeoutMs);
    });
    const call = mcp.handleMessage({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } });
    const reply = await Promise.race([call, timeout]).finally(() => clearTimeout(timer));
    if (reply.error) throw new Error(`MCP error ${reply.error.code}: ${reply.error.message}`);
    return toolOutput(name, reply.result);
  }
  return { callTool };
}

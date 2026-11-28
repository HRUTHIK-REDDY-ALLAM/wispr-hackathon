#!/usr/bin/env node
// Runs the Vaachak MCP server over stdio, for MCP clients that start a local
// process (Claude Desktop, Claude Code, IDEs). One JSON-RPC message per line.
// stdout carries only MCP messages; all logs go to stderr.

import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createMcpServer, rpcError } from './server.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* no .env file: use real environment variables */ }

const mcp = createMcpServer();
const write = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return write(rpcError(null, -32700, 'Parse error')); }
  const reply = await mcp.handleMessage(msg);
  if (reply) write(reply);
});

console.error('Vaachak MCP server (stdio) ready.');

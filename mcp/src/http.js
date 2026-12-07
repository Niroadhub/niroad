// The hosted endpoint at niroadsign.com/mcp. Stateless: each POST builds a fresh server, answers, and keeps nothing.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { configFromQuery } from './network.js';
import { createServer } from './server.js';

// No cookies or keys ride on these requests, so any origin may call it.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Protocol-Version, Mcp-Session-Id',
};

function rpcError(status, code, message) {
  return Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status, headers: CORS });
}

// Logs which tools ran, never their arguments: those hold wallet addresses.
function toolNames(body) {
  return (Array.isArray(body) ? body : [body])
    .filter((m) => m && m.method === 'tools/call')
    .map((m) => String(m.params?.name ?? '?'));
}

export async function handleHttp(req, { client, log = console.info } = {}) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') {
    return new Response('Niroad MCP answers POST requests from an MCP client. Add https://niroadsign.com/mcp to yours.\n', {
      status: 405,
      headers: { ...CORS, Allow: 'POST, OPTIONS', 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  let config;
  try {
    config = configFromQuery(new URL(req.url).searchParams);
  } catch (err) {
    return rpcError(400, -32602, err.message);
  }
  let body;
  try {
    body = await req.json();
  } catch {
    return rpcError(400, -32700, 'Parse error: the request body is not JSON.');
  }

  const tools = toolNames(body);
  if (tools.length) log(`niroad mcp ${config.network.key}: ${tools.join(', ')}`);

  const server = createServer(config, client);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(req, { parsedBody: body });
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

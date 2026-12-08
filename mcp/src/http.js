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

// Logs what kind of request came in, never tool arguments: those hold wallet addresses.
// Every name below comes from the client, so anything unexpected is logged as "other".
const safe = (v, re) => (typeof v === 'string' && re.test(v) && !/0x[0-9a-f]{6}/i.test(v) ? v : 'other');

function describe(body) {
  const all = (Array.isArray(body) ? body : [body]).map((m) => {
    if (m && typeof m === 'object' && !('method' in m) && ('result' in m || 'error' in m)) return 'response';
    const method = safe(m?.method, /^[a-z]+(\/[a-zA-Z]+)*$/);
    if (method === 'tools/call') return `tools/call ${safe(m.params?.name, /^niroad_[a-z_]{1,40}$/)}`;
    if (method === 'initialize') return `initialize (${safe(m.params?.clientInfo?.name, /^[\w.\- ]{1,40}$/)})`;
    return method;
  });
  return all.length > 10 ? [...all.slice(0, 10), `${all.length - 10} more`] : all;
}

export async function handleHttp(req, { client, log = console.info } = {}) {
  if (req.method === 'OPTIONS') {
    log('niroad mcp: OPTIONS');
    return new Response(null, { status: 204, headers: CORS });
  }
  if (req.method !== 'POST') {
    log(`niroad mcp: ${safe(req.method, /^[A-Z]{1,10}$/)} refused`);
    return new Response('Niroad MCP answers POST requests from an MCP client. Add https://niroadsign.com/mcp to yours.\n', {
      status: 405,
      headers: { ...CORS, Allow: 'POST, OPTIONS', 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  let config;
  try {
    config = configFromQuery(new URL(req.url).searchParams);
  } catch (err) {
    log('niroad mcp: bad URL settings');
    return rpcError(400, -32602, err.message);
  }
  let body;
  try {
    body = await req.json();
  } catch {
    log('niroad mcp: body not JSON');
    return rpcError(400, -32700, 'Parse error: the request body is not JSON.');
  }

  log(`niroad mcp ${config.network.key}: ${describe(body).join(', ')}`);

  const server = createServer(config, client);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(req, { parsedBody: body });
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

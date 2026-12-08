import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleHttp } from '../src/http.js';
import { configFromQuery } from '../src/network.js';

const H = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const RECIPIENT = '0x1111111111111111111111111111111111111111';
const quiet = { log: () => {} };
const post = (query, body) =>
  handleHttp(new Request(`https://niroadsign.com/mcp${query}`, { method: 'POST', headers: H, body: JSON.stringify(body) }), quiet);
const call = (query, name, args, id = 1) => post(query, { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const textOf = async (res) => (await res.json()).result.content.map((c) => c.text).join('\n');

test('answers initialize and lists the eight tools over HTTP', async () => {
  const init = await post('', {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
  });
  assert.equal(init.status, 200);
  assert.equal(init.headers.get('access-control-allow-origin'), '*');
  assert.equal((await init.json()).result.serverInfo.name, 'niroad');
  const list = await (await post('', { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
  assert.equal(list.result.tools.length, 8);
});

test('takes network and limits from the URL, and enforces them', async () => {
  const net = await textOf(await call('?network=testnet&max_eth=0.1', 'niroad_network', {}));
  assert.match(net, /chain id 46630/);
  assert.match(net, /Max ETH per draft: 0\.1/);
  assert.match(net, /Sign page: https:\/\/niroadsign\.com\/sign/);
  const big = await (await call('?max_eth=0.01', 'niroad_draft_transfer', { to: RECIPIENT, amount: '0.5' })).json();
  assert.equal(big.result.isError, true);
  assert.match(big.result.content[0].text, /more ETH than max_eth/);
  const stranger = await (await call(`?allow_to=${RECIPIENT}`, 'niroad_draft_transfer', { to: '0x2222222222222222222222222222222222222222', amount: '0.001' })).json();
  assert.match(stranger.result.content[0].text, /not in allow_to/);
  const ok = await textOf(await call(`?allow_to=${RECIPIENT}&max_eth=0.1`, 'niroad_draft_transfer', { to: RECIPIENT, amount: '0.05' }));
  assert.match(ok, /https:\/\/niroadsign\.com\/sign#d=/);
});

test('refuses bad settings, bad bodies and other methods', async () => {
  assert.equal((await post('?max_eth=lots', {})).status, 400);
  assert.equal((await post('?network=goerli', {})).status, 400);
  assert.equal((await post('?allow_to=0x12', {})).status, 400);
  const notJson = await handleHttp(new Request('https://niroadsign.com/mcp', { method: 'POST', headers: H, body: '{' }), quiet);
  assert.equal(notJson.status, 400);
  assert.equal((await handleHttp(new Request('https://niroadsign.com/mcp'), quiet)).status, 405);
  const pre = await handleHttp(new Request('https://niroadsign.com/mcp', { method: 'OPTIONS' }), quiet);
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
});

test('logs the kind of request and the tool, never arguments or addresses', async () => {
  const lines = [];
  const log = { log: (l) => lines.push(l) };
  const send = (body, query = '') =>
    handleHttp(new Request(`https://niroadsign.com/mcp${query}`, { method: 'POST', headers: H, body: JSON.stringify(body) }), log);
  await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2' } } });
  await send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  await send({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, '?network=testnet');
  await send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'niroad_draft_transfer', arguments: { to: RECIPIENT, amount: '0.01' } } });
  await send({ jsonrpc: '2.0', id: 4, method: 'initialize', params: { clientInfo: { name: `me ${RECIPIENT}` } } });
  await send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: RECIPIENT } });
  await send([{ jsonrpc: '2.0', id: 6, result: {} }, 7, null]);
  await send({}, '?max_eth=lots');
  await handleHttp(new Request('https://niroadsign.com/mcp'), log);
  await handleHttp(new Request('https://niroadsign.com/mcp', { method: 'OPTIONS' }), log);
  assert.deepEqual(lines, [
    'niroad mcp mainnet: initialize (claude-code)',
    'niroad mcp mainnet: notifications/initialized',
    'niroad mcp testnet: tools/list',
    'niroad mcp mainnet: tools/call niroad_draft_transfer',
    'niroad mcp mainnet: initialize (other)',
    'niroad mcp mainnet: tools/call other',
    'niroad mcp mainnet: response, other, other',
    'niroad mcp: bad URL settings',
    'niroad mcp: GET refused',
    'niroad mcp: OPTIONS',
  ]);
  assert.ok(lines.every((l) => !/0x/i.test(l)));
});

test('a URL cannot change the RPC or the sign page', () => {
  const c = configFromQuery(new URLSearchParams('rpc_url=https://evil.test&sign_url=https://evil.test/sign'));
  assert.equal(c.signUrl, 'https://niroadsign.com/sign');
  assert.equal(c.network.rpc, 'https://rpc.mainnet.chain.robinhood.com');
});

// The hosted function is bundled from web/, so it runs on web's copies of these packages.
test('web pins the same SDK, zod and viem as the MCP server', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8')).dependencies;
  const [mcp, web] = await Promise.all([read('../package.json'), read('../../web/package.json')]);
  for (const name of ['@modelcontextprotocol/sdk', 'zod', 'viem']) {
    assert.equal(web[name]?.replace(/^\^/, ''), mcp[name], `${name} differs between mcp/ and web/`);
  }
});

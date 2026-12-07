import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { decodeFunctionData, erc20Abi, maxUint256 } from 'viem';
import { decodeDraft, encodeDraft, payloadFromLink } from '../src/draft.js';

const entry = fileURLToPath(new URL('../src/index.js', import.meta.url));
const RECIPIENT = '0x1111111111111111111111111111111111111111';
const CONTRACT = '0x2222222222222222222222222222222222222222';

async function connect(env = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { ...process.env, COSIGN_SIGN_URL: 'https://example.test/sign', ...env },
  });
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(transport);
  return client;
}
const textOf = (res) => res.content.map((c) => c.text).join('\n');
const linkOf = (res) => textOf(res).split('\n').find((l) => l.startsWith('https://'));

test('lists the seven tools', async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'cosign_balance',
    'cosign_draft_call',
    'cosign_draft_pons_buy',
    'cosign_draft_swap',
    'cosign_draft_transfer',
    'cosign_network',
    'cosign_read_draft',
  ]);
  await client.close();
});

test('drafts an ETH transfer into a decodable link', async () => {
  const client = await connect();
  const res = await client.callTool({ name: 'cosign_draft_transfer', arguments: { to: RECIPIENT, amount: '0.05', note: 'Rent split' } });
  assert.ok(!res.isError, textOf(res));
  const link = linkOf(res);
  assert.ok(link.startsWith('https://example.test/sign#d='));
  const d = decodeDraft(payloadFromLink(link));
  assert.equal(d.chainId, 4663);
  assert.equal(d.value, '50000000000000000');
  assert.equal(d.data, '0x');
  assert.equal(d.note, 'Rent split');
  assert.ok(d.expiresAt - d.createdAt === 1800);
  await client.close();
});

test('drafts an approve call with a uint256 max argument', async () => {
  const client = await connect({ COSIGN_NETWORK: 'testnet' });
  const res = await client.callTool({
    name: 'cosign_draft_call',
    arguments: {
      contract: CONTRACT,
      signature: 'function approve(address spender, uint256 amount)',
      args: [RECIPIENT, maxUint256.toString()],
    },
  });
  assert.ok(!res.isError, textOf(res));
  const d = decodeDraft(payloadFromLink(linkOf(res)));
  assert.equal(d.chainId, 46630);
  const call = decodeFunctionData({ abi: erc20Abi, data: d.data });
  assert.equal(call.functionName, 'approve');
  assert.equal(call.args[1], maxUint256);
  await client.close();
});

test('refuses drafts above COSIGN_MAX_ETH and outside COSIGN_ALLOW_TO', async () => {
  const client = await connect({ COSIGN_MAX_ETH: '0.01', COSIGN_ALLOW_TO: RECIPIENT });
  const big = await client.callTool({ name: 'cosign_draft_transfer', arguments: { to: RECIPIENT, amount: '0.5' } });
  assert.ok(big.isError);
  assert.match(textOf(big), /COSIGN_MAX_ETH/);
  const stranger = await client.callTool({ name: 'cosign_draft_transfer', arguments: { to: CONTRACT, amount: '0.001' } });
  assert.ok(stranger.isError);
  assert.match(textOf(stranger), /COSIGN_ALLOW_TO/);
  await client.close();
});

test('reads a draft link back', async () => {
  const client = await connect();
  const payload = encodeDraft({ v: 1, chainId: 4663, to: RECIPIENT, value: '1', data: '0x', createdAt: 1, expiresAt: 2 });
  const res = await client.callTool({ name: 'cosign_read_draft', arguments: { link: `https://x/sign#d=${payload}` } });
  assert.match(textOf(res), /To: 0x1111111111111111111111111111111111111111/);
  await client.close();
});

test('rejects tampered payloads', () => {
  assert.throws(() => decodeDraft('not-json'), /not a Cosign draft/);
  const bad = Buffer.from(JSON.stringify({ v: 1, chainId: 4663, to: 'nope', value: '1', data: '0x' })).toString('base64url');
  assert.throws(() => decodeDraft(bad), /not an address/);
});

test('swap and Pons tools refuse on testnet without touching the chain', async () => {
  const client = await connect({ COSIGN_NETWORK: 'testnet' });
  const swap = await client.callTool({ name: 'cosign_draft_swap', arguments: { tokenIn: 'ETH', tokenOut: CONTRACT, amount: '0.01' } });
  assert.ok(swap.isError);
  assert.match(textOf(swap), /mainnet only/);
  const buy = await client.callTool({ name: 'cosign_draft_pons_buy', arguments: { token: CONTRACT, amount: '0.01', from: RECIPIENT } });
  assert.ok(buy.isError);
  assert.match(textOf(buy), /mainnet only/);
  await client.close();
});

test('draft links carry an optional subject token', () => {
  const now = 1765100000;
  const d = decodeDraft(encodeDraft({ v: 1, chainId: 4663, to: CONTRACT, value: '0', data: '0x', subject: RECIPIENT, createdAt: now, expiresAt: now + 60 }));
  assert.equal(d.subject, RECIPIENT);
});

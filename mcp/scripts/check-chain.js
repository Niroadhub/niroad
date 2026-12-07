#!/usr/bin/env node
// Read-only check of the swap and Pons paths against Robinhood Chain mainnet. It sends nothing:
// every trade is an eth_call from a placeholder address whose ETH balance is overridden for the call.
//   node --env-file=.env.local scripts/check-chain.js [--token 0x…] [--pons 0x…]
// --token: an ERC-20 with a Uniswap v3 pool against WETH (default: the PONS token from the Pons docs).
// --pons:  a Pons v2 launch still on its bonding curve, paired with ETH.
import { decodeFunctionResult, formatEther, getAddress, parseEther } from 'viem';
import { loadConfig, makeClient } from '../src/network.js';
import { PONS, UNISWAP, planPonsBuy, planSwap, ponsCurveAbi, ponsFactoryAbi, routerAbi } from '../src/trade.js';

const PONS_TOKEN = getAddress('0x39dbed3a2bd333467115de45665cc57f813c4571');
const WETH_FROM_DOCS = getAddress('0x0bd7d308f8e1639fab988df18a8011f41eacad73');
const PROBE = getAddress('0x00000000000000000000000000000000c05160e0');

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : undefined; };
const config = loadConfig({ ...process.env, COSIGN_NETWORK: 'mainnet' });
const client = makeClient(config.network);
let failed = 0;
const pass = (m) => console.log(`PASS  ${m}`);
const fail = (m, err) => { failed++; console.log(`FAIL  ${m}${err ? `: ${err.shortMessage ?? err.message}` : ''}`); };
const skip = (m) => console.log(`SKIP  ${m}`);

async function step(name, fn) {
  try {
    const out = await fn();
    pass(out ? `${name}: ${out}` : name);
    return true;
  } catch (err) {
    fail(name, err);
    return false;
  }
}

console.log(`RPC host: ${new URL(config.network.rpc).host} (the key, if any, is not printed)\n`);

const reachable = await step('chain id is 4663', async () => {
  const id = await client.getChainId();
  if (id !== 4663) throw new Error(`got ${id}`);
});
if (reachable) {
  const block = await client.getBlock();
  console.log(`INFO  block ${block.number} at ${new Date(Number(block.timestamp) * 1000).toISOString()}`);
}
if (!reachable) {
  console.log('\nThe RPC did not answer. Check COSIGN_RPC_URL in mcp/.env.local.');
  process.exit(1);
}

for (const [name, address] of [['SwapRouter02', UNISWAP.router], ['QuoterV2', UNISWAP.quoter], ['Pons v2 factory', PONS.factory]]) {
  await step(`${name} has code at ${address}`, async () => {
    const code = await client.getCode({ address });
    if (!code || code === '0x') throw new Error('no contract there');
  });
}

await step('SwapRouter02.WETH9() matches the WETH in the Pons docs', async () => {
  const weth = getAddress(await client.readContract({ address: UNISWAP.router, abi: routerAbi, functionName: 'WETH9' }));
  if (weth !== WETH_FROM_DOCS) throw new Error(`router says ${weth}`);
  return weth;
});

const override = [{ address: PROBE, balance: parseEther('10') }];
const deadline = Math.floor(Date.now() / 1000) + 1800;
const token = getAddress(arg('token') ?? PONS_TOKEN);

await step(`swap 0.001 ETH for ${token} simulates through the router`, async () => {
  const plan = await planSwap(client, { tokenIn: 'ETH', tokenOut: token, amount: '0.001', deadline });
  const { data } = await client.call({ account: PROBE, to: plan.tx.to, data: plan.tx.data, value: plan.tx.valueWei, stateOverride: override });
  const results = decodeFunctionResult({ abi: routerAbi, functionName: 'multicall', data });
  const out = decodeFunctionResult({ abi: routerAbi, functionName: 'exactInputSingle', data: results[0] });
  return `${plan.summary}; the call returns ${out} raw units (quote ${plan.quote.out}, ${plan.quote.fee / 10000}% pool)`;
});

await step(`swap ${token} back to ETH builds a plan with an approval first`, async () => {
  const plan = await planSwap(client, { tokenIn: token, tokenOut: 'ETH', amount: '1', from: PROBE, deadline });
  if (!plan.approve) throw new Error('expected an approval link for a wallet with no allowance');
  return plan.summary;
});

const pons = arg('pons');
if (!pons) {
  skip('Pons buy: pass --pons <token> with a launch still on its bonding curve (pick one on ponsfamily.com)');
} else {
  const launch = await client.readContract({ address: PONS.factory, abi: ponsFactoryAbi, functionName: 'getLaunchedToken', args: [getAddress(pons)] })
    .catch((err) => { fail('getLaunchedToken', err); return null; });
  if (launch) {
    console.log(`INFO  launch ${pons}: exists ${launch.exists}, phase ${launch.phase}, curve ${launch.curve}, pair ${launch.pairToken}`);
    await step(`Pons buy of 0.0005 ETH of ${pons} simulates on the curve`, async () => {
      const plan = await planPonsBuy(client, { token: pons, amount: '0.0005', from: PROBE });
      if (plan.tx.valueWei === 0n) throw new Error('this launch is paired with a token; the check only simulates ETH pairs');
      const { data } = await client.call({ account: PROBE, to: plan.tx.to, data: plan.tx.data, value: plan.tx.valueWei, stateOverride: override });
      const got = decodeFunctionResult({ abi: ponsCurveAbi, functionName: 'buy', data });
      return `${plan.summary}; the curve returns ${got} raw units against a quote of ${plan.quote.out} (${formatEther(got)} if 18 decimals)`;
    });
  }
}

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed. Nothing was sent.');
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
// Read-only check of the swap and Pons paths against Robinhood Chain mainnet. It sends nothing:
// every trade is an eth_call from a placeholder address whose ETH balance is overridden for the call.
//   node --env-file=.env.local scripts/check-chain.js [--token 0x…] [--pons 0x…]
// --token: an ERC-20 with a Uniswap v3 pool against WETH (default: the PONS token from the Pons docs).
// --pons:  a Pons v2 launch paired with ETH, on its bonding curve or graduated to Uniswap v4.
import { decodeFunctionResult, encodeFunctionData, erc20Abi, formatEther, formatUnits, getAddress, parseAbi, parseEther } from 'viem';
import { loadConfig, makeClient } from '../src/network.js';
import { PHASE, PONS, PONS_POOL_LAUNCH, UNISWAP, UNISWAP_V4, decodeV4Buy, findPonsLaunch, planPonsBuy, planPonsSell, planSwap, ponsCurveAbi, routerAbi, v4QuoterAbi } from '../src/trade.js';

const PONS_TOKEN = getAddress('0x39dbed3a2bd333467115de45665cc57f813c4571');
const WETH_FROM_DOCS = getAddress('0x0bd7d308f8e1639fab988df18a8011f41eacad73');
const PROBE = getAddress('0x00000000000000000000000000000000c05160e0');

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : undefined; };
const config = loadConfig({ ...process.env, NIROAD_NETWORK: 'mainnet' });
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
  console.log('\nThe RPC did not answer. Check NIROAD_RPC_URL in mcp/.env.local.');
  process.exit(1);
}

for (const [name, address] of [
  ['SwapRouter02', UNISWAP.router], ['QuoterV2', UNISWAP.quoter], ['Pons v2 factory', PONS.factory], ['Pons v2 hook', PONS.hook],
  ['Pons pool launch factory', PONS_POOL_LAUNCH.factory], ['Pons pool launch hook', PONS_POOL_LAUNCH.hook],
  ['Universal Router', UNISWAP_V4.universalRouter], ['v4 Quoter', UNISWAP_V4.quoter], ['Permit2', UNISWAP_V4.permit2],
]) {
  await step(`${name} has code at ${address}`, async () => {
    const code = await client.getCode({ address });
    if (!code || code === '0x') throw new Error('no contract there');
  });
}

await step('the pool launch factory and its hook share the v2 factory\'s owner, and the hook names that factory', async () => {
  const read = (address, fn) => client.readContract({ address, abi: parseAbi([`function ${fn}() view returns (address)`]), functionName: fn }).then(getAddress);
  const [owner, factoryOwner, hookOwner, hookFactory] = await Promise.all([read(PONS.factory, 'owner'), read(PONS_POOL_LAUNCH.factory, 'owner'), read(PONS_POOL_LAUNCH.hook, 'owner'), read(PONS_POOL_LAUNCH.hook, 'factory')]);
  if (factoryOwner !== owner || hookOwner !== owner) throw new Error(`owners differ: v2 ${owner}, factory ${factoryOwner}, hook ${hookOwner}`);
  if (hookFactory !== PONS_POOL_LAUNCH.factory) throw new Error(`the hook names ${hookFactory}`);
  return `owner ${owner}`;
});

await step('SwapRouter02.WETH9() matches the WETH in the Pons docs', async () => {
  const weth = getAddress(await client.readContract({ address: UNISWAP.router, abi: routerAbi, functionName: 'WETH9' }));
  if (weth !== WETH_FROM_DOCS) throw new Error(`router says ${weth}`);
  return weth;
});

const override = [{ address: PROBE, balance: parseEther('10') }];
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const multicall3Abi = parseAbi(['function getEthBalance(address addr) view returns (uint256 balance)']);
const token = getAddress(arg('token') ?? PONS_TOKEN);

await step(`swap 0.001 ETH for ${token} simulates through the router`, async () => {
  const plan = await planSwap(client, { tokenIn: 'ETH', tokenOut: token, amount: '0.001' });
  const { data } = await client.call({ account: PROBE, to: plan.tx.to, data: plan.tx.data, value: plan.tx.valueWei, stateOverride: override });
  const results = decodeFunctionResult({ abi: routerAbi, functionName: 'multicall', data });
  const out = decodeFunctionResult({ abi: routerAbi, functionName: 'exactInputSingle', data: results[0] });
  return `${plan.summary}; the call returns ${out} raw units (quote ${plan.quote.out}, ${plan.quote.fee / 10000}% pool)`;
});

await step(`swap ${token} back to ETH builds a plan with an approval first`, async () => {
  const plan = await planSwap(client, { tokenIn: token, tokenOut: 'ETH', amount: '1', from: PROBE });
  if (!plan.approve) throw new Error('expected an approval link for a wallet with no allowance');
  return plan.summary;
});

const pons = arg('pons');
if (!pons) {
  skip('Pons buy: pass --pons <token>, a Pons launch paired with ETH, on its curve or graduated (pick one on ponsfamily.com)');
} else {
  const found = await findPonsLaunch(client, pons);
  if (!found) fail('getLaunchedToken', new Error('no known Pons factory launched this token'));
  const launch = found?.launch;
  if (launch) {
    console.log(`INFO  launch ${pons}: factory ${found.factory}, phase ${launch.phase}, curve ${launch.curve}, pair ${launch.pairToken}`);
    if (launch.phase === PHASE.pool) await step(`Pons buy of 0.0005 ETH of ${pons} simulates in its Uniswap v4 pool`, async () => {
      const plan = await planPonsBuy(client, { token: pons, amount: '0.0005', from: PROBE });
      if (plan.tx.valueWei === 0n) throw new Error('this launch is paired with a token; the check only simulates ETH pairs');
      const v4 = decodeV4Buy(plan.tx.data);
      if (getAddress(v4.poolKey.hooks) !== found.hook) throw new Error('the pool key does not carry its factory\'s Pons hook');
      // Quote, buy and balance in one simulated block, so a trade landing in between cannot skew the comparison.
      const quoteCall = encodeFunctionData({ abi: v4QuoterAbi, functionName: 'quoteExactInputSingle', args: [{ poolKey: v4.poolKey, zeroForOne: v4.zeroForOne, exactAmount: v4.amountIn, hookData: '0x' }] });
      const balCall = encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [PROBE] });
      const [blockResult] = await client.simulateBlocks({ blocks: [{ stateOverrides: override, calls: [
        { account: PROBE, to: UNISWAP_V4.quoter, data: quoteCall },
        { account: PROBE, to: plan.tx.to, data: plan.tx.data, value: plan.tx.valueWei },
        { account: PROBE, to: getAddress(pons), data: balCall },
      ] }] });
      const [buy, bal] = blockResult.calls.slice(1);
      if (buy.status !== 'success') throw new Error('the router reverted');
      const [quoted] = decodeFunctionResult({ abi: v4QuoterAbi, functionName: 'quoteExactInputSingle', data: blockResult.calls[0].data });
      const got = BigInt(bal.data);
      if (got < v4.amountOutMinimum) throw new Error(`got ${got}, below the minimum ${v4.amountOutMinimum}`);
      return `${plan.summary}; the pool pays ${got} raw units against a same-block quote of ${quoted}${got === quoted ? ' (equal)' : ''}`;
    });
    if (launch.phase === PHASE.pool) await step(`Pons sell of the ${pons} just bought simulates in its Uniswap v4 pool`, async () => {
      const buy = await planPonsBuy(client, { token: pons, amount: '0.0005', from: PROBE });
      if (buy.tx.valueWei === 0n) throw new Error('this launch is paired with a token; the check only simulates ETH pairs');
      const bal = encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [PROBE] });
      const [first] = await client.simulateBlocks({ blocks: [{ stateOverrides: override, calls: [{ account: PROBE, to: buy.tx.to, data: buy.tx.data, value: buy.tx.valueWei }, { account: PROBE, to: getAddress(pons), data: bal }] }] });
      const held = BigInt(first.calls[1].data);
      // The probe holds nothing until the buy lands, so the plan reads a stand-in balance; the block below does the buy for real.
      const holds = { ...client, readContract: (a) => (a.functionName === 'balanceOf' ? Promise.resolve(held) : client.readContract(a)) };
      const sell = await planPonsSell(holds, { token: pons, amount: formatUnits(held, 18), from: PROBE });
      const v4 = decodeV4Buy(sell.tx.data);
      if (v4.zeroForOne || getAddress(v4.poolKey.hooks) !== found.hook) throw new Error('the sell is not token to ETH in the Pons pool');
      const quoteCall = encodeFunctionData({ abi: v4QuoterAbi, functionName: 'quoteExactInputSingle', args: [{ poolKey: v4.poolKey, zeroForOne: false, exactAmount: v4.amountIn, hookData: '0x' }] });
      const eth = encodeFunctionData({ abi: multicall3Abi, functionName: 'getEthBalance', args: [PROBE] });
      const [block] = await client.simulateBlocks({ blocks: [{ stateOverrides: override, calls: [
        { account: PROBE, to: buy.tx.to, data: buy.tx.data, value: buy.tx.valueWei },
        ...sell.approvals.map((a) => ({ account: PROBE, to: a.to, data: a.data })),
        { account: PROBE, to: UNISWAP_V4.quoter, data: quoteCall },
        { account: PROBE, to: MULTICALL3, data: eth },
        { account: PROBE, to: sell.tx.to, data: sell.tx.data },
        { account: PROBE, to: MULTICALL3, data: eth },
      ] }] });
      const n = block.calls.length;
      const sold = block.calls[n - 2];
      if (sold.status !== 'success') throw new Error('the router reverted the sell');
      const [quoted] = decodeFunctionResult({ abi: v4QuoterAbi, functionName: 'quoteExactInputSingle', data: block.calls[n - 4].data });
      const got = BigInt(block.calls[n - 1].data) - BigInt(block.calls[n - 3].data);
      if (got < v4.amountOutMinimum) throw new Error(`got ${got} wei, below the minimum ${v4.amountOutMinimum}`);
      return `${sell.summary}; ${sell.approvals.length} approvals first; the pool pays ${formatEther(got)} ETH against a same-block quote of ${formatEther(quoted)}${got === quoted ? ' (equal)' : ''}`;
    });
    else await step(`Pons buy of 0.0005 ETH of ${pons} simulates on the curve`, async () => {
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

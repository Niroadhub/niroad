import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, erc20Abi, getAddress, parseEther, parseUnits, zeroAddress } from 'viem';
import { PONS, UNISWAP, planPonsBuy, planSwap, ponsCurveAbi, quotePonsBuy, routerAbi } from '../src/trade.js';

const WETH = getAddress('0x0bd7d308f8e1639fab988df18a8011f41eacad73');
const NVDA = getAddress('0x3333333333333333333333333333333333333333');
const USDG = getAddress('0x4444444444444444444444444444444444444444');
const MEME = getAddress('0x5555555555555555555555555555555555555555');
const CURVE = getAddress('0x6666666666666666666666666666666666666666');
const ME = getAddress('0x7777777777777777777777777777777777777777');
const tokens = { [NVDA]: ['NVDA', 18], [USDG]: ['USDG', 6], [MEME]: ['MEME', 18], [WETH]: ['WETH', 18] };

// A stand-in for viem's public client: answers only the reads these plans make.
function fakeClient({ quotes = {}, allowance = 0n, launch = {}, curve = {} } = {}) {
  return {
    async readContract({ address, functionName, args }) {
      if (functionName === 'WETH9') return WETH;
      if (functionName === 'symbol') return tokens[getAddress(address)][0];
      if (functionName === 'decimals') return tokens[getAddress(address)][1];
      if (functionName === 'allowance') return allowance;
      if (functionName === 'getLaunchedToken') {
        assert.equal(address, PONS.factory);
        return { exists: true, phase: 0, curve: CURVE, pairToken: zeroAddress, ...launch };
      }
      const c = { readyToGraduate: false, getReserves: [parseEther('2'), parseUnits('900000000', 18)], sellableTokens: parseUnits('700000000', 18), feeBps: 100n, creatorTaxBps: 0n, currentSnipeTaxBps: 0n, ...curve };
      if (functionName in c) return c[functionName];
      throw new Error(`unexpected read ${functionName}`);
    },
    async simulateContract({ address, args }) {
      assert.equal(address, UNISWAP.quoter);
      const out = quotes[args[0].fee];
      if (out === undefined) throw new Error('no pool');
      return { result: [out, 0n, 0, 0n] };
    },
  };
}

function unpackSwap(data) {
  const outer = decodeFunctionData({ abi: routerAbi, data });
  assert.equal(outer.functionName, 'multicall');
  return { deadline: outer.args[0], calls: outer.args[1].map((d) => decodeFunctionData({ abi: routerAbi, data: d })) };
}

test('swap ETH for a stock token picks the best fee tier and pays out to the signer', async () => {
  const client = fakeClient({ quotes: { 500: parseUnits('2', 18), 3000: parseUnits('2.5', 18) } });
  const plan = await planSwap(client, { tokenIn: 'ETH', tokenOut: NVDA, amount: '0.05', slippagePercent: 1, deadline: 1900000000 });
  assert.equal(plan.tx.to, UNISWAP.router);
  assert.equal(plan.tx.valueWei, parseEther('0.05'));
  assert.equal(plan.approve, null);
  const { deadline, calls } = unpackSwap(plan.tx.data);
  assert.equal(deadline, 1900000000n);
  assert.equal(calls.length, 1);
  const p = calls[0].args[0];
  assert.equal(p.tokenIn, WETH);
  assert.equal(p.tokenOut, NVDA);
  assert.equal(p.fee, 3000);
  assert.equal(p.recipient, '0x0000000000000000000000000000000000000001');
  assert.equal(p.amountOutMinimum, parseUnits('2.475', 18));
  assert.match(plan.summary, /at least 2\.475 NVDA/);
});

test('swap a token for ETH unwraps to the signer and asks for an approval first', async () => {
  const client = fakeClient({ quotes: { 3000: parseEther('0.01') }, allowance: 0n });
  const plan = await planSwap(client, { tokenIn: USDG, tokenOut: 'ETH', amount: '25', from: ME, deadline: 1900000000 });
  assert.equal(plan.tx.valueWei, 0n);
  const { calls } = unpackSwap(plan.tx.data);
  assert.deepEqual(calls.map((c) => c.functionName), ['exactInputSingle', 'unwrapWETH9']);
  assert.equal(calls[0].args[0].recipient, '0x0000000000000000000000000000000000000002');
  assert.equal(calls[0].args[0].amountIn, 25_000_000n);
  assert.equal(calls[1].args[0], calls[0].args[0].amountOutMinimum);
  const approve = decodeFunctionData({ abi: erc20Abi, data: plan.approve.data });
  assert.equal(plan.approve.to, USDG);
  assert.deepEqual(approve.args, [UNISWAP.router, 25_000_000n]);
});

test('swap skips the approval when the allowance already covers it', async () => {
  const client = fakeClient({ quotes: { 500: parseEther('0.01') }, allowance: 10n ** 30n });
  const plan = await planSwap(client, { tokenIn: USDG, tokenOut: 'ETH', amount: '25', from: ME, deadline: 1900000000 });
  assert.equal(plan.approve, null);
});

test('swap refuses when no pool quotes the pair', async () => {
  await assert.rejects(planSwap(fakeClient(), { tokenIn: 'ETH', tokenOut: NVDA, amount: '1', deadline: 1 }), /No Uniswap v3 pool/);
});

test('swap refuses slippage above 5 percent', async () => {
  await assert.rejects(planSwap(fakeClient(), { tokenIn: 'ETH', tokenOut: NVDA, amount: '1', slippagePercent: 9, deadline: 1 }), /between 0.01 and 5/);
});

test('Pons quote matches the curve math from the docs', () => {
  const q = quotePonsBuy({ quoteIn: 1000n, quoteReserve: 10000n, tokenReserve: 10000n, feeBps: 100n, creatorTaxBps: 200n, snipeBps: 0n, sellable: 10n ** 9n });
  // fees = 10 + 20 = 30; net 970; out = 970 * 10000 / 10970 = 884
  assert.equal(q.fees, 30n);
  assert.equal(q.tokensOut, 884n);
  assert.equal(q.partial, false);
  const capped = quotePonsBuy({ quoteIn: 1000n, quoteReserve: 10000n, tokenReserve: 10000n, feeBps: 100n, creatorTaxBps: 0n, snipeBps: 9900n, sellable: 10n ** 9n });
  // snipe is capped at 10000 - 100 - 0 - 100 = 9800 bps, so the buyer nets 1%
  assert.equal(capped.fees, 10n + 980n);
});

test('Pons buy on an ETH launch sends value and names the buyer as recipient', async () => {
  const plan = await planPonsBuy(fakeClient(), { token: MEME, amount: '0.02', from: ME, slippagePercent: 2 });
  assert.equal(plan.tx.to, CURVE);
  assert.equal(plan.tx.valueWei, parseEther('0.02'));
  assert.equal(plan.approve, null);
  const call = decodeFunctionData({ abi: ponsCurveAbi, data: plan.tx.data });
  assert.equal(call.functionName, 'buy');
  assert.equal(call.args[0], parseEther('0.02'));
  assert.equal(call.args[2], ME);
  const net = parseEther('0.02') - parseEther('0.0002');
  const out = (net * parseUnits('900000000', 18)) / (parseEther('2') + net);
  assert.equal(call.args[1], (out * 9800n) / 10000n);
});

test('Pons buy on a stock-token pair adds an approval for the curve', async () => {
  const plan = await planPonsBuy(fakeClient({ launch: { pairToken: NVDA } }), { token: MEME, amount: '1.5', from: ME });
  assert.equal(plan.tx.valueWei, 0n);
  assert.equal(plan.approve.to, NVDA);
  assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: plan.approve.data }).args, [CURVE, parseUnits('1.5', 18)]);
});

test('Pons buy refuses graduated and unknown tokens', async () => {
  await assert.rejects(planPonsBuy(fakeClient({ launch: { phase: 2 } }), { token: MEME, amount: '1', from: ME }), /left the Pons bonding curve/);
  await assert.rejects(planPonsBuy(fakeClient({ launch: { exists: false } }), { token: MEME, amount: '1', from: ME }), /not launched by the current Pons v2 factory/);
  await assert.rejects(planPonsBuy(fakeClient({ curve: { readyToGraduate: true } }), { token: MEME, amount: '1', from: ME }), /sold out/);
});

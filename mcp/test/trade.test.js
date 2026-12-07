import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, erc20Abi, getAddress, parseEther, parseUnits, zeroAddress } from 'viem';
import { NO_DEADLINE, PERMIT2_NO_EXPIRY, PONS, PONS_POOL_LAUNCH, UNISWAP, UNISWAP_V4, decodeV4Buy, permit2Abi, planPonsBuy, planPonsSell, planSwap, ponsCurveAbi, quotePonsBuy, quotePonsSell, routerAbi } from '../src/trade.js';

const WETH = getAddress('0x0bd7d308f8e1639fab988df18a8011f41eacad73');
const NVDA = getAddress('0x3333333333333333333333333333333333333333');
const USDG = getAddress('0x4444444444444444444444444444444444444444');
const MEME = getAddress('0x5555555555555555555555555555555555555555');
const CURVE = getAddress('0x6666666666666666666666666666666666666666');
const ME = getAddress('0x7777777777777777777777777777777777777777');
const tokens = { [NVDA]: ['NVDA', 18], [USDG]: ['USDG', 6], [MEME]: ['MEME', 18], [WETH]: ['WETH', 18] };

// A stand-in for viem's public client: answers only the reads these plans make.
function fakeClient({ quotes = {}, allowance = 0n, launch = {}, curve = {}, v4Out = parseUnits('5000', 18), permit2 = [0n, 0, 0], balance = parseUnits('10000000', 18) } = {}) {
  return {
    async readContract({ address, functionName, args }) {
      if (functionName === 'WETH9') return WETH;
      if (functionName === 'symbol') return tokens[getAddress(address)][0];
      if (functionName === 'decimals') return tokens[getAddress(address)][1];
      if (functionName === 'balanceOf') return balance;
      if (functionName === 'allowance') return getAddress(address) === UNISWAP_V4.permit2 ? permit2 : allowance;
      if (functionName === 'getLaunchedToken') {
        const { factory = PONS.factory, ...rest } = launch;
        if (address !== factory) return { exists: false };
        return { exists: true, phase: 0, curve: CURVE, pairToken: zeroAddress, poolFee: 0, tickSpacing: 200, creatorTaxBps: 0, ...rest };
      }
      const c = { readyToGraduate: false, getReserves: [parseEther('2'), parseUnits('900000000', 18)], sellableTokens: parseUnits('700000000', 18), feeBps: 100n, creatorTaxBps: 0n, currentSnipeTaxBps: 0n, ...curve };
      if (functionName in c) return c[functionName];
      throw new Error(`unexpected read ${functionName}`);
    },
    async simulateContract({ address, args }) {
      if (address === UNISWAP_V4.quoter) return { result: [v4Out, 0n] };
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
  const open = await planSwap(client, { tokenIn: 'ETH', tokenOut: NVDA, amount: '0.05', slippagePercent: 1 });
  assert.equal(unpackSwap(open.tx.data).deadline, NO_DEADLINE);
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

test('Pons buy after graduation goes through the Universal Router into the v4 pool with the Pons hook', async () => {
  const plan = await planPonsBuy(fakeClient({ launch: { phase: 2, creatorTaxBps: 300 } }), { token: MEME, amount: '0.01', from: ME });
  assert.equal(plan.venue, 'pool');
  assert.equal(plan.tx.to, UNISWAP_V4.universalRouter);
  assert.equal(plan.tx.valueWei, parseEther('0.01'));
  assert.deepEqual(plan.approvals, []);
  const v4 = decodeV4Buy(plan.tx.data);
  assert.equal(v4.poolKey.currency0, zeroAddress);
  assert.equal(v4.poolKey.currency1, MEME);
  assert.equal(v4.poolKey.hooks, PONS.hook);
  assert.equal(v4.poolKey.tickSpacing, 200);
  assert.equal(v4.zeroForOne, true);
  assert.equal(v4.amountIn, parseEther('0.01'));
  assert.equal(v4.amountOutMinimum, parseUnits('4950', 18));
  assert.equal(v4.maxHopSlippage, 0n);
  assert.equal(v4.settleCurrency, zeroAddress);
  assert.equal(v4.takeCurrency, MEME);
  assert.equal(v4.takeMin, v4.amountOutMinimum);
  assert.equal(v4.deadline, NO_DEADLINE);
  assert.equal(plan.quote.taxBps, 400);
});

test('Pons buy finds a launch from the pool launch factory and uses that factory\'s hook', async () => {
  const launch = { factory: PONS_POOL_LAUNCH.factory, phase: 2, curve: zeroAddress, creatorTaxBps: 200 };
  const plan = await planPonsBuy(fakeClient({ launch }), { token: MEME, amount: '0.01', from: ME });
  assert.equal(plan.venue, 'pool');
  assert.equal(plan.tx.to, UNISWAP_V4.universalRouter);
  assert.equal(decodeV4Buy(plan.tx.data).poolKey.hooks, PONS_POOL_LAUNCH.hook);
});

test('Pons pool buy paid in a token asks for the Permit2 approvals it is missing', async () => {
  const plan = await planPonsBuy(fakeClient({ launch: { phase: 2, pairToken: USDG } }), { token: MEME, amount: '10', from: ME });
  assert.equal(plan.tx.valueWei, 0n);
  assert.deepEqual(plan.approvals.map((a) => a.to), [USDG, UNISWAP_V4.permit2]);
  assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: plan.approvals[0].data }).args, [UNISWAP_V4.permit2, 10_000_000n]);
  assert.deepEqual(decodeFunctionData({ abi: permit2Abi, data: plan.approvals[1].data }).args, [USDG, UNISWAP_V4.universalRouter, 10_000_000n, PERMIT2_NO_EXPIRY]);
  const v4 = decodeV4Buy(plan.tx.data);
  // USDG sorts below MEME here, so it is currency0 and the buy is zeroForOne.
  assert.equal(v4.poolKey.currency0, USDG);
  assert.equal(v4.zeroForOne, true);

  const ready = await planPonsBuy(fakeClient({ launch: { phase: 2, pairToken: USDG }, allowance: 10n ** 30n, permit2: [10n ** 30n, 2 ** 47, 0] }), { token: MEME, amount: '10', from: ME, deadline: 1900000000 });
  assert.deepEqual(ready.approvals, []);
});

test('Pons buy refuses a swept launch, unknown tokens and a sold-out curve', async () => {
  await assert.rejects(planPonsBuy(fakeClient({ launch: { phase: 1 } }), { token: MEME, amount: '1', from: ME }), /pool is not open yet/);
  await assert.rejects(planPonsBuy(fakeClient({ launch: { exists: false } }), { token: MEME, amount: '1', from: ME }), /not launched by a Pons factory Niroad knows/);
  await assert.rejects(planPonsBuy(fakeClient({ curve: { readyToGraduate: true } }), { token: MEME, amount: '1', from: ME }), /sold out/);
});

test('Pons sell on the curve approves the curve for the exact amount and pays the seller', async () => {
  const plan = await planPonsSell(fakeClient(), { token: MEME, amount: '1000000', from: ME });
  assert.equal(plan.venue, 'curve');
  assert.equal(plan.tx.to, CURVE);
  assert.equal(plan.tx.valueWei, 0n);
  const tokensIn = parseUnits('1000000', 18);
  assert.deepEqual(plan.approvals.map((a) => a.to), [MEME]);
  assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: plan.approvals[0].data }).args, [CURVE, tokensIn]);
  const { quoteOut } = quotePonsSell({ tokensIn, quoteReserve: parseEther('2'), tokenReserve: parseUnits('900000000', 18), feeBps: 100n, creatorTaxBps: 0n });
  const call = decodeFunctionData({ abi: ponsCurveAbi, data: plan.tx.data });
  assert.equal(call.functionName, 'sell');
  assert.deepEqual(call.args, [tokensIn, (quoteOut * 9900n) / 10000n, ME]);
  assert.equal(plan.quote.taxBps, 100);

  const approved = await planPonsSell(fakeClient({ allowance: 10n ** 30n }), { token: MEME, amount: '1000000', from: ME });
  assert.deepEqual(approved.approvals, []);
});

test('Pons sell math takes the fee and creator tax off the ETH paid out', () => {
  const q = quotePonsSell({ tokensIn: 100n, quoteReserve: 1000n, tokenReserve: 900n, feeBps: 100n, creatorTaxBps: 200n });
  // 100 * 1000 / (900 + 100) = 100 gross, less 1% and 2%.
  assert.equal(q.quoteOut, 97n);
});

test('Pons sell in a pool launch pool goes token to ETH through Permit2 and the factory hook', async () => {
  const launch = { factory: PONS_POOL_LAUNCH.factory, phase: 2, curve: zeroAddress, creatorTaxBps: 200 };
  const plan = await planPonsSell(fakeClient({ launch, v4Out: parseEther('0.01') }), { token: MEME, amount: '50000', from: ME });
  assert.equal(plan.venue, 'pool');
  assert.equal(plan.tx.to, UNISWAP_V4.universalRouter);
  assert.equal(plan.tx.valueWei, 0n);
  const amount = parseUnits('50000', 18);
  assert.deepEqual(plan.approvals.map((a) => a.to), [MEME, UNISWAP_V4.permit2]);
  assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: plan.approvals[0].data }).args, [UNISWAP_V4.permit2, amount]);
  assert.deepEqual(decodeFunctionData({ abi: permit2Abi, data: plan.approvals[1].data }).args, [MEME, UNISWAP_V4.universalRouter, amount, PERMIT2_NO_EXPIRY]);
  const v4 = decodeV4Buy(plan.tx.data);
  assert.equal(v4.poolKey.hooks, PONS_POOL_LAUNCH.hook);
  assert.equal(v4.zeroForOne, false);
  assert.equal(v4.amountIn, amount);
  assert.equal(v4.settleCurrency, MEME);
  assert.equal(v4.takeCurrency, zeroAddress);
  assert.equal(v4.amountOutMinimum, parseEther('0.0099'));
  assert.equal(plan.quote.taxBps, 300);
});

test('Pons sell refuses a short balance, a closed curve and unknown tokens', async () => {
  await assert.rejects(planPonsSell(fakeClient({ balance: 5n }), { token: MEME, amount: '1', from: ME }), /less than the 1 to sell/);
  await assert.rejects(planPonsSell(fakeClient({ curve: { readyToGraduate: true } }), { token: MEME, amount: '1', from: ME }), /Sells are closed/);
  await assert.rejects(planPonsSell(fakeClient({ launch: { phase: 1 } }), { token: MEME, amount: '1', from: ME }), /pool is not open yet/);
  await assert.rejects(planPonsSell(fakeClient({ launch: { exists: false } }), { token: MEME, amount: '1', from: ME }), /not launched by a Pons factory Niroad knows/);
});

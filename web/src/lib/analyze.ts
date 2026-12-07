// Reads a draft against the chain and turns it into plain sentences. Nothing here trusts the
// agent's note: every field shown as fact comes from the calldata or from the chain itself.
import {
  createPublicClient,
  decodeFunctionData,
  defineChain,
  erc20Abi,
  formatEther,
  formatUnits,
  fallback,
  http,
  getAddress,
  maxUint256,
  zeroAddress,
  type PublicClient,
} from 'viem';
import type { Draft } from './draft';
import { ADDRESS_THIS, MSG_SENDER, PONS_FACTORIES, UNISWAP, UNISWAP_V4, decodeV4Buy, gapPercent, permit2Abi, ponsCurveAbi, ponsFactoryAbi, quotePonsBuy, quotePonsSell, quoterAbi, routerAbi, v4QuoterAbi, type V4Buy } from './known';
import { networks, type NetworkId } from '../data/site';

export type Check = { state: 'ok' | 'warn' | 'pending' | 'info'; text: string };

export type Reading = {
  action: string;
  counterparty: { label: string; address: `0x${string}` };
  amount?: string;
  checks: Check[];
  canSign: boolean;
};

export function networkFor(chainId: number) {
  return (networks as Record<number, (typeof networks)[NetworkId]>)[chainId] ?? null;
}

export function chainFor(chainId: number) {
  const n = networkFor(chainId);
  if (!n) return null;
  return defineChain({
    id: n.id,
    name: n.name,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [n.rpc] } },
    blockExplorers: { default: { name: 'Explorer', url: n.explorer } },
  });
}

export function clientFor(chainId: number): PublicClient | null {
  const chain = chainFor(chainId);
  if (!chain) return null;
  const urls = rpcUrls(chainId);
  const transport = urls.length > 1 ? fallback(urls.map((u) => http(u, { timeout: 12_000 }))) : http(urls[0], { timeout: 12_000 });
  return createPublicClient({ chain, transport }) as PublicClient;
}

export function rpcUrls(chainId: number): string[] {
  const n = networkFor(chainId) as { rpc: string; fallbackRpc?: string } | null;
  return n ? [n.rpc, n.fallbackRpc].filter((u): u is string => !!u) : [];
}

type Decoded =
  | { kind: 'native' }
  | { kind: 'transfer'; to: `0x${string}`; raw: bigint }
  | { kind: 'approve'; spender: `0x${string}`; raw: bigint }
  | { kind: 'transferFrom'; from: `0x${string}`; to: `0x${string}`; raw: bigint }
  | { kind: 'swap'; tokenIn: `0x${string}`; tokenOut: `0x${string}`; fee: number; recipient: `0x${string}`; amountIn: bigint; minOut: bigint; unwrap: boolean; deadline: bigint }
  | { kind: 'ponsBuy'; quoteIn: bigint; minOut: bigint; recipient: `0x${string}` }
  | { kind: 'ponsSell'; tokensIn: bigint; minOut: bigint; recipient: `0x${string}` }
  | ({ kind: 'poolBuy' } & V4Buy)
  | { kind: 'permit2Approve'; token: `0x${string}`; spender: `0x${string}`; raw: bigint; expiration: number }
  | { kind: 'unknown'; selector: string };

function decodeSwap(d: Draft): Decoded | null {
  if (getAddress(d.to) !== UNISWAP.router) return null;
  try {
    const outer = decodeFunctionData({ abi: routerAbi, data: d.data });
    if (outer.functionName !== 'multicall') return null;
    const [deadline, inner] = outer.args as [bigint, `0x${string}`[]];
    const calls = inner.map((c) => decodeFunctionData({ abi: routerAbi, data: c }));
    const swap = calls[0];
    if (swap?.functionName !== 'exactInputSingle') return null;
    const unwrap = calls.length === 2 && calls[1].functionName === 'unwrapWETH9';
    if (calls.length > (unwrap ? 2 : 1)) return null;
    const p = (swap.args as any)[0];
    return { kind: 'swap', tokenIn: p.tokenIn, tokenOut: p.tokenOut, fee: p.fee, recipient: p.recipient, amountIn: p.amountIn, minOut: p.amountOutMinimum, unwrap, deadline };
  } catch {
    return null;
  }
}

function decodePonsBuy(d: Draft): Decoded | null {
  try {
    const call = decodeFunctionData({ abi: ponsCurveAbi, data: d.data });
    if (call.functionName === 'sell') {
      const [tokensIn, minOut, recipient] = call.args as [bigint, bigint, `0x${string}`];
      return { kind: 'ponsSell', tokensIn, minOut, recipient };
    }
    if (call.functionName !== 'buy') return null;
    const [quoteIn, minOut, recipient] = call.args as [bigint, bigint, `0x${string}`];
    return { kind: 'ponsBuy', quoteIn, minOut, recipient };
  } catch {
    return null;
  }
}

function decodeV4(d: Draft): Decoded | null {
  const to = getAddress(d.to);
  if (to === UNISWAP_V4.universalRouter) {
    const buy = decodeV4Buy(d.data);
    return buy ? { kind: 'poolBuy', ...buy } : null;
  }
  if (to === UNISWAP_V4.permit2) {
    try {
      const call = decodeFunctionData({ abi: permit2Abi, data: d.data });
      if (call.functionName !== 'approve') return null;
      const [token, spender, raw, expiration] = call.args;
      return { kind: 'permit2Approve', token, spender, raw, expiration };
    } catch {
      return null;
    }
  }
  return null;
}

export function decodeCall(d: Draft): Decoded {
  if (d.data === '0x') return { kind: 'native' };
  const trade = decodeSwap(d) ?? decodeV4(d) ?? decodePonsBuy(d);
  if (trade) return trade;
  try {
    const call = decodeFunctionData({ abi: erc20Abi, data: d.data });
    if (call.functionName === 'transfer') return { kind: 'transfer', to: call.args[0], raw: call.args[1] };
    if (call.functionName === 'approve') return { kind: 'approve', spender: call.args[0], raw: call.args[1] };
    if (call.functionName === 'transferFrom') return { kind: 'transferFrom', from: call.args[0], to: call.args[1], raw: call.args[2] };
  } catch {
    /* not an ERC-20 call */
  }
  return { kind: 'unknown', selector: d.data.slice(0, 10) };
}

async function tokenMeta(client: PublicClient, token: `0x${string}`) {
  try {
    const [symbol, decimals] = await Promise.all([
      client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
      client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    return { symbol, decimals };
  } catch {
    return null;
  }
}

async function isContract(client: PublicClient, address: `0x${string}`) {
  const code = await client.getCode({ address });
  return !!code && code !== '0x';
}

/** Reading that needs no network: used for the first paint and when the RPC is unreachable. */
export function offlineReading(d: Draft): Reading {
  const call = decodeCall(d);
  const eth = formatEther(BigInt(d.value));
  if (call.kind === 'native') {
    return { action: `Send ${eth} ETH`, counterparty: { label: 'To', address: d.to }, amount: `${eth} ETH`, checks: [], canSign: true };
  }
  if (call.kind === 'unknown') {
    return { action: 'Call a contract', counterparty: { label: 'Contract', address: d.to }, checks: [], canSign: true };
  }
  if (call.kind === 'swap') {
    return { action: 'Swap tokens on Uniswap', counterparty: { label: 'Router', address: d.to }, checks: [], canSign: true };
  }
  if (call.kind === 'ponsBuy') {
    return { action: 'Buy a token on a bonding curve', counterparty: { label: 'Curve', address: d.to }, checks: [], canSign: true };
  }
  if (call.kind === 'ponsSell') {
    return { action: 'Sell a token on a bonding curve', counterparty: { label: 'Curve', address: d.to }, checks: [], canSign: true };
  }
  if (call.kind === 'poolBuy') {
    const takesEth = (call.zeroForOne ? call.poolKey.currency1 : call.poolKey.currency0) === zeroAddress;
    return { action: takesEth ? 'Sell a token in a Uniswap v4 pool' : 'Buy a token in a Uniswap v4 pool', counterparty: { label: 'Router', address: d.to }, checks: [], canSign: true };
  }
  if (call.kind === 'permit2Approve') {
    return { action: 'Allow spending through Permit2', counterparty: { label: 'Spender', address: call.spender }, checks: [], canSign: true };
  }
  const who = call.kind === 'approve' ? call.spender : call.to;
  const verb = call.kind === 'approve' ? 'Allow spending of a token' : 'Send a token';
  return { action: verb, counterparty: { label: call.kind === 'approve' ? 'Spender' : 'To', address: who }, checks: [], canSign: true };
}

const units = (raw: bigint, meta: { symbol: string; decimals: number }) => `${trim(formatUnits(raw, meta.decimals))} ${meta.symbol}`;
const trim = (s: string) => (s.includes('.') ? s.replace(/(\.\d{0,6})\d*$/, '$1').replace(/\.?0+$/, '') : s);
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

async function readSwap(client: PublicClient, d: Draft, s: Extract<Decoded, { kind: 'swap' }>, reading: Reading, checks: Check[], signer?: `0x${string}`) {
  const weth = getAddress(await client.readContract({ address: UNISWAP.router, abi: routerAbi, functionName: 'WETH9' }));
  const payEth = getAddress(s.tokenIn) === weth && BigInt(d.value) > 0n;
  const [inMeta, outMeta] = await Promise.all([
    payEth ? { symbol: 'ETH', decimals: 18 } : tokenMeta(client, s.tokenIn),
    s.unwrap ? { symbol: 'ETH', decimals: 18 } : tokenMeta(client, s.tokenOut),
  ]);
  if (!inMeta || !outMeta) {
    checks.push({ state: 'warn', text: 'One side of this swap does not answer like a token. Do not sign unless you expected it.' });
    return;
  }
  reading.action = `Swap ${units(s.amountIn, inMeta)} for at least ${units(s.minOut, outMeta)}`;
  reading.amount = units(s.amountIn, inMeta);
  checks.push({ state: 'ok', text: `The router is Uniswap v3 SwapRouter02 at ${UNISWAP.router}, the address in Uniswap's deployment list for Robinhood Chain.` });
  if (payEth && BigInt(d.value) !== s.amountIn) checks.push({ state: 'warn', text: 'The ETH attached does not match the amount being swapped. Do not sign this.' });
  if (!payEth && BigInt(d.value) > 0n) checks.push({ state: 'warn', text: `It also attaches ${formatEther(BigInt(d.value))} ETH that the swap does not use.` });

  const toSigner = s.unwrap ? same(s.recipient, ADDRESS_THIS) : same(s.recipient, MSG_SENDER) || same(s.recipient, signer);
  checks.push(toSigner
    ? { state: 'ok', text: `The ${outMeta.symbol} goes to the wallet that signs, which is you.` }
    : { state: 'warn', text: `The ${outMeta.symbol} goes to ${s.recipient}, not to the wallet that signs.` });

  try {
    const { result } = await client.simulateContract({
      address: UNISWAP.quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle',
      args: [{ tokenIn: s.tokenIn, tokenOut: s.unwrap ? weth : s.tokenOut, amountIn: s.amountIn, fee: s.fee, sqrtPriceLimitX96: 0n }],
    });
    const gap = gapPercent(result[0], s.minOut);
    checks.push(gap > 5
      ? { state: 'warn', text: `Uniswap quotes ${units(result[0], outMeta)} right now. The draft accepts as little as ${gap.toFixed(1)}% less, which is a wide price window.` }
      : gap < 0
        ? { state: 'warn', text: `Uniswap quotes ${units(result[0], outMeta)} right now, below the draft's minimum. The swap would revert.` }
        : { state: 'ok', text: `Uniswap quotes ${units(result[0], outMeta)} right now. The draft accepts at most ${gap.toFixed(1)}% less.` });
  } catch {
    checks.push({ state: 'warn', text: `Uniswap returned no quote for this pair in the ${s.fee / 10000}% pool.` });
  }
  deadlineCheck(s.deadline, 'swap', checks);
}

/** Asks each known Pons factory for the token's launch, and returns it with that factory's hook. */
async function findPonsLaunch(client: PublicClient, token: `0x${string}`) {
  for (const { factory, hook } of PONS_FACTORIES) {
    const launch = await client.readContract({ address: factory, abi: ponsFactoryAbi, functionName: 'getLaunchedToken', args: [token] }).catch(() => null);
    if (launch?.exists) return { launch, hook };
  }
  return null;
}

async function readPonsBuy(client: PublicClient, d: Draft, b: Extract<Decoded, { kind: 'ponsBuy' }>, reading: Reading, checks: Check[], signer?: `0x${string}`) {
  const launch = d.subject ? (await findPonsLaunch(client, d.subject))?.launch : null;
  if (!launch || !same(launch.curve, d.to)) {
    reading.action = 'Call buy on an unrecognised contract';
    checks.push({ state: 'warn', text: 'Niroad could not confirm on the Pons factory that this contract is the bonding curve of a Pons launch. Do not sign unless you know it.' });
    return;
  }
  const ethPair = launch.pairToken === zeroAddress;
  const [payMeta, tokenMetaRead] = await Promise.all([ethPair ? { symbol: 'ETH', decimals: 18 } : tokenMeta(client, launch.pairToken), tokenMeta(client, launch.token)]);
  if (!payMeta || !tokenMetaRead) {
    checks.push({ state: 'warn', text: 'The launch token or its pair asset does not answer like a token.' });
    return;
  }
  reading.action = `Buy at least ${units(b.minOut, tokenMetaRead)} for ${units(b.quoteIn, payMeta)}`;
  reading.amount = units(b.quoteIn, payMeta);
  checks.push({ state: 'ok', text: `This is the bonding curve of ${tokenMetaRead.symbol} (${launch.token}), confirmed on the Pons factory.` });
  if (launch.phase !== 0) checks.push({ state: 'warn', text: `${tokenMetaRead.symbol} has left its bonding curve. A buy here would fail.` });
  if (ethPair ? BigInt(d.value) !== b.quoteIn : BigInt(d.value) > 0n) checks.push({ state: 'warn', text: 'The ETH attached does not match what the curve expects. The buy would revert.' });
  const buyer = signer ?? d.from;
  checks.push(same(b.recipient, buyer)
    ? { state: 'ok', text: `The tokens go to ${signer ? 'your wallet' : 'the expected signer'}.` }
    : { state: 'warn', text: `The tokens go to ${b.recipient}${buyer ? `, not to ${signer ? 'your wallet' : 'the expected signer'}` : ''}.` });

  const read = (functionName: any, args?: any) => client.readContract({ address: d.to, abi: ponsCurveAbi, functionName, args } as any) as Promise<any>;
  try {
    const [reserves, sellable, feeBps, creatorTaxBps, snipeBps] = await Promise.all([read('getReserves'), read('sellableTokens'), read('feeBps'), read('creatorTaxBps'), read('currentSnipeTaxBps', [b.recipient])]);
    const quote = quotePonsBuy({ quoteIn: b.quoteIn, quoteReserve: reserves[0], tokenReserve: reserves[1], feeBps, creatorTaxBps, snipeBps, sellable });
    const gap = gapPercent(quote, b.minOut);
    const tax = Number(feeBps + creatorTaxBps) / 100;
    checks.push(gap > 5
      ? { state: 'warn', text: `The curve gives ${units(quote, tokenMetaRead)} right now. The draft accepts as little as ${gap.toFixed(1)}% less.` }
      : { state: 'ok', text: `The curve gives ${units(quote, tokenMetaRead)} right now, after ${tax}% in fees and creator tax. The draft accepts at most ${Math.max(gap, 0).toFixed(1)}% less.` });
    if (snipeBps > 0n) checks.push({ state: 'warn', text: `A launch snipe tax of ${Number(snipeBps) / 100}% applies right now. It ends a few seconds after launch.` });
  } catch {
    checks.push({ state: 'warn', text: 'Niroad could not read the curve reserves to check the price.' });
  }
}

async function readPonsSell(client: PublicClient, d: Draft, b: Extract<Decoded, { kind: 'ponsSell' }>, reading: Reading, checks: Check[], signer?: `0x${string}`): Promise<boolean> {
  let pending = false;
  const launch = d.subject ? (await findPonsLaunch(client, d.subject))?.launch : null;
  if (!launch || !same(launch.curve, d.to)) {
    reading.action = 'Call sell on an unrecognised contract';
    checks.push({ state: 'warn', text: 'Niroad could not confirm on the Pons factory that this contract is the bonding curve of a Pons launch. Do not sign unless you know it.' });
    return pending;
  }
  const ethPair = launch.pairToken === zeroAddress;
  const [getMeta, tokenMetaRead] = await Promise.all([ethPair ? { symbol: 'ETH', decimals: 18 } : tokenMeta(client, launch.pairToken), tokenMeta(client, launch.token)]);
  if (!getMeta || !tokenMetaRead) {
    checks.push({ state: 'warn', text: 'The launch token or its pair asset does not answer like a token.' });
    return pending;
  }
  reading.action = `Sell ${units(b.tokensIn, tokenMetaRead)} for at least ${units(b.minOut, getMeta)}`;
  reading.amount = units(b.tokensIn, tokenMetaRead);
  checks.push({ state: 'ok', text: `This is the bonding curve of ${tokenMetaRead.symbol} (${launch.token}), confirmed on the Pons factory.` });
  if (launch.phase !== 0) checks.push({ state: 'warn', text: `${tokenMetaRead.symbol} has left its bonding curve. A sell here would fail; it sells in its pool now.` });
  if (BigInt(d.value) > 0n) checks.push({ state: 'warn', text: 'A sell attaches no ETH, but this draft does. Do not sign this.' });
  const seller = signer ?? d.from;
  checks.push(same(b.recipient, seller)
    ? { state: 'ok', text: `The ${getMeta.symbol} goes to ${signer ? 'your wallet' : 'the expected signer'}.` }
    : { state: 'warn', text: `The ${getMeta.symbol} goes to ${b.recipient}${seller ? `, not to ${signer ? 'your wallet' : 'the expected signer'}` : ''}.` });
  if (seller) {
    const allowed = await client.readContract({ address: launch.token, abi: erc20Abi, functionName: 'allowance', args: [seller, d.to] }).catch(() => null);
    pending = allowed !== null && allowed < b.tokensIn;
    if (allowed !== null) checks.push(allowed >= b.tokensIn
      ? { state: 'ok', text: `The curve may already take this ${tokenMetaRead.symbol}.` }
      : { state: 'info', text: `Sign the approval link that came with this draft first. Until then the curve cannot take the ${tokenMetaRead.symbol} and the sell would fail.` });
  }

  const read = (functionName: any) => client.readContract({ address: d.to, abi: ponsCurveAbi, functionName } as any) as Promise<any>;
  try {
    const [reserves, feeBps, creatorTaxBps, ready] = await Promise.all([read('getReserves'), read('feeBps'), read('creatorTaxBps'), read('readyToGraduate')]);
    if (ready) checks.push({ state: 'warn', text: 'The curve has sold out and is waiting to graduate. Sells are closed until its pool opens.' });
    const quote = quotePonsSell({ tokensIn: b.tokensIn, quoteReserve: reserves[0], tokenReserve: reserves[1], feeBps, creatorTaxBps });
    const gap = gapPercent(quote, b.minOut);
    const tax = Number(feeBps + creatorTaxBps) / 100;
    checks.push(gap > 5
      ? { state: 'warn', text: `The curve pays ${units(quote, getMeta)} right now. The draft accepts as little as ${gap.toFixed(1)}% less.` }
      : gap < 0
        ? { state: 'warn', text: `The curve pays ${units(quote, getMeta)} right now, below the draft's minimum. The sell would revert.` }
        : { state: 'ok', text: `The curve pays ${units(quote, getMeta)} right now, after ${tax}% in fees and creator tax. The draft accepts at most ${gap.toFixed(1)}% less.` });
  } catch {
    checks.push({ state: 'warn', text: 'Niroad could not read the curve reserves to check the price.' });
  }
  return pending;
}

async function readPoolBuy(client: PublicClient, d: Draft, b: Extract<Decoded, { kind: 'poolBuy' }>, reading: Reading, checks: Check[], signer?: `0x${string}`): Promise<boolean> {
  let pending = false;
  const pay = b.zeroForOne ? b.poolKey.currency0 : b.poolKey.currency1;
  const get = b.zeroForOne ? b.poolKey.currency1 : b.poolKey.currency0;
  const payEth = pay === zeroAddress;
  const eth = { symbol: 'ETH', decimals: 18 };
  const [payMeta, getMeta] = await Promise.all([payEth ? eth : tokenMeta(client, pay), get === zeroAddress ? eth : tokenMeta(client, get)]);
  if (!payMeta || !getMeta) {
    checks.push({ state: 'warn', text: 'One side of this pool does not answer like a token. Do not sign unless you expected it.' });
    return pending;
  }
  // A buy takes the Pons token out of the pool; a sell pays it in. Whichever side Pons launched, paired with the other, is the token.
  let found = await findPonsLaunch(client, get);
  let selling = false;
  if (!found || !same(found.launch.pairToken, pay)) {
    const other = await findPonsLaunch(client, pay);
    if (other && same(other.launch.pairToken, get)) [found, selling] = [other, true];
  }
  const [token, tokenM, what] = selling ? [pay, payMeta, 'sell' as const] : [get, getMeta, 'buy' as const];
  reading.action = selling
    ? `Sell ${units(b.amountIn, payMeta)} for at least ${units(b.amountOutMinimum, getMeta)}`
    : `Buy at least ${units(b.amountOutMinimum, getMeta)} for ${units(b.amountIn, payMeta)}`;
  reading.amount = units(b.amountIn, payMeta);
  checks.push({ state: 'ok', text: `The router is the Uniswap Universal Router at ${UNISWAP_V4.universalRouter}, the address in the Pons docs for Robinhood Chain.` });

  // The pool must be the one Pons opened for this token: same pair, fee, spacing and the Pons hook.
  const launch = found?.launch;
  const isPons = !!found && !!launch && same(b.poolKey.hooks, found.hook)
    && Number(launch.poolFee) === b.poolKey.fee && Number(launch.tickSpacing) === b.poolKey.tickSpacing;
  if (!isPons) {
    checks.push({ state: 'warn', text: `Niroad could not confirm on a Pons factory that this is the Pons pool of ${tokenM.symbol}. Do not sign unless you know this pool.` });
  } else {
    checks.push({ state: 'ok', text: `This is the Uniswap v4 pool of ${tokenM.symbol} (${token}), with the Pons hook, confirmed on the Pons factory.` });
    if (launch.phase !== 2) checks.push({ state: 'warn', text: `${tokenM.symbol} has no open pool yet. The ${what} would fail.` });
    if (d.subject && !same(d.subject, token)) checks.push({ state: 'warn', text: `The agent said this ${what} was for ${d.subject}, but the pool trades ${token}.` });
  }
  const consistent = same(b.settleCurrency, pay) && same(b.takeCurrency, get) && b.settleAmount === b.amountIn && b.takeMin === b.amountOutMinimum;
  if (!consistent) checks.push({ state: 'warn', text: 'The amounts paid and taken do not match the swap itself. Do not sign this.' });
  if (payEth ? BigInt(d.value) !== b.amountIn : BigInt(d.value) > 0n) checks.push({ state: 'warn', text: 'The ETH attached does not match what the swap pays. Do not sign this.' });
  checks.push({ state: 'ok', text: `The ${getMeta.symbol} goes to the wallet that signs, which is you. This router call has no other recipient.` });
  if (!payEth) {
    const owner = signer ?? d.from;
    const [erc, p2] = owner ? await Promise.all([
      client.readContract({ address: pay, abi: erc20Abi, functionName: 'allowance', args: [owner, UNISWAP_V4.permit2] }).catch(() => null),
      client.readContract({ address: UNISWAP_V4.permit2, abi: permit2Abi, functionName: 'allowance', args: [owner, pay, UNISWAP_V4.universalRouter] }).catch(() => null),
    ]) : [null, null];
    pending = erc !== null && p2 !== null && (erc < b.amountIn || p2[0] < b.amountIn || p2[1] <= Date.now() / 1000);
    checks.push(erc !== null && p2 !== null && !pending
      ? { state: 'ok', text: `The router may already take this ${payMeta.symbol} through Permit2.` }
      : { state: 'info', text: `The router takes the ${payMeta.symbol} through Permit2. Sign the approval links that came with this draft first.` });
  }

  try {
    const { result } = await client.simulateContract({
      address: UNISWAP_V4.quoter, abi: v4QuoterAbi, functionName: 'quoteExactInputSingle',
      args: [{ poolKey: b.poolKey, zeroForOne: b.zeroForOne, exactAmount: b.amountIn, hookData: '0x' }],
    });
    const gap = gapPercent(result[0], b.amountOutMinimum);
    const creator = isPons ? Number(launch.creatorTaxBps) : 0;
    const tax = !isPons ? '' : creator ? ` after the 1% Pons fee and a ${creator / 100}% creator tax` : ' after the 1% Pons fee';
    checks.push(gap > 5
      ? { state: 'warn', text: `The pool gives ${units(result[0], getMeta)} right now${tax}. The draft accepts as little as ${gap.toFixed(1)}% less, which is a wide price window.` }
      : gap < 0
        ? { state: 'warn', text: `The pool gives ${units(result[0], getMeta)} right now, below the draft's minimum. The buy would revert.` }
        : { state: 'ok', text: `The pool gives ${units(result[0], getMeta)} right now${tax}. The draft accepts at most ${gap.toFixed(1)}% less.` });
  } catch {
    checks.push({ state: 'warn', text: 'The Uniswap v4 quoter returned no price for this pool.' });
  }
  deadlineCheck(b.deadline, what, checks);
  return pending;
}

async function readPermit2Approve(client: PublicClient, a: Extract<Decoded, { kind: 'permit2Approve' }>, reading: Reading, checks: Check[]) {
  const meta = await tokenMeta(client, a.token);
  const unlimited = a.raw === (1n << 160n) - 1n;
  const amount = unlimited ? 'unlimited' : meta ? units(a.raw, meta) : `${a.raw} base units`;
  reading.action = unlimited ? `Allow unlimited ${meta?.symbol ?? 'token'} spending through Permit2` : `Allow spending of ${amount} through Permit2`;
  reading.amount = unlimited ? 'Unlimited' : amount;
  checks.push({ state: 'ok', text: `Permit2 at ${UNISWAP_V4.permit2} is Uniswap's approval contract. This sets what one app may take through it.` });
  checks.push(same(a.spender, UNISWAP_V4.universalRouter)
    ? { state: 'ok', text: 'The app is the Uniswap Universal Router. Approvals like this come before a Uniswap v4 trade paid in a token, such as a buy with a stock token or a sell.' }
    : { state: 'warn', text: `The app is ${a.spender}, not the Uniswap Universal Router. Sign only if you know it.` });
  if (unlimited) checks.push({ state: 'warn', text: 'This is an unlimited approval. That app can take every unit of this token you hold through Permit2.' });
  checks.push(a.expiration >= 2 ** 48 - 1
    ? { state: 'info', text: 'It has no end date. A trade that takes this amount uses it up.' }
    : { state: 'info', text: `It lapses on its own at ${new Date(a.expiration * 1000).toLocaleString()}.` });
}

// Niroad drafts trades with no time limit. Links from older versions, or other agents, may still carry one.
function deadlineCheck(deadline: bigint, what: 'swap' | 'buy' | 'sell', checks: Check[]) {
  if (deadline >= 1n << 255n) {
    checks.push({ state: 'info', text: `The ${what} has no time limit.` });
    return;
  }
  const at = new Date(Number(deadline) * 1000).toLocaleString();
  checks.push(Number(deadline) < Date.now() / 1000
    ? { state: 'warn', text: `The ${what} had to land before ${at}. It would revert now. Ask your agent for a new draft.` }
    : { state: 'info', text: `The ${what} reverts by itself after ${at}.` });
}

export async function analyze(d: Draft, signer?: `0x${string}`): Promise<Reading> {
  const reading = offlineReading(d);
  const checks: Check[] = [];
  if (signer && d.from && signer.toLowerCase() !== d.from.toLowerCase()) {
    checks.push({ state: 'warn', text: `The agent drafted this for ${d.from}, but you connected ${signer}.` });
  }

  const client = clientFor(d.chainId);
  if (!client) {
    return { ...reading, checks: [{ state: 'warn', text: `Niroad does not support chain ${d.chainId}. Do not sign this.` }], canSign: false };
  }

  try {
    const call = decodeCall(d);
    let approvalPending = false;
    if (call.kind === 'native') {
      const contract = await isContract(client, d.to);
      checks.push(contract
        ? { state: 'warn', text: 'The recipient is a contract, not a wallet. ETH sent to a contract may not be recoverable.' }
        : { state: 'ok', text: 'The recipient is a wallet, not a contract.' });
    } else if (call.kind === 'swap') {
      await readSwap(client, d, call, reading, checks, signer);
    } else if (call.kind === 'ponsBuy') {
      await readPonsBuy(client, d, call, reading, checks, signer);
    } else if (call.kind === 'ponsSell') {
      approvalPending = await readPonsSell(client, d, call, reading, checks, signer);
    } else if (call.kind === 'poolBuy') {
      approvalPending = await readPoolBuy(client, d, call, reading, checks, signer);
    } else if (call.kind === 'permit2Approve') {
      await readPermit2Approve(client, call, reading, checks);
    } else if (call.kind === 'unknown') {
      checks.push({ state: 'warn', text: `Niroad cannot read this call (function ${call.selector}). Sign only if you trust this contract and asked for this action.` });
      if (BigInt(d.value) > 0n) checks.push({ state: 'info', text: `It also attaches ${formatEther(BigInt(d.value))} ETH.` });
    } else {
      const meta = await tokenMeta(client, d.to);
      if (!meta) {
        checks.push({ state: 'warn', text: 'The contract does not answer like a token. Sign only if you expected this.' });
      }
      const units = meta ? `${formatUnits(call.raw, meta.decimals)} ${meta.symbol}` : `${call.raw.toString()} base units`;
      if (call.kind === 'approve') {
        const unlimited = call.raw === maxUint256;
        reading.action = unlimited ? `Allow unlimited ${meta?.symbol ?? 'token'} spending` : `Allow spending of ${units}`;
        reading.amount = unlimited ? 'Unlimited' : units;
        if (unlimited) checks.push({ state: 'warn', text: 'This is an unlimited approval. The spender can take every unit of this token you hold, now and later.' });
        if (same(call.spender, UNISWAP.router)) checks.push({ state: 'info', text: 'The spender is the Uniswap v3 router. Approvals like this come before a swap.' });
        if (same(call.spender, UNISWAP_V4.permit2)) checks.push({ state: 'info', text: 'The spender is Permit2, Uniswap\'s approval contract. A second approval inside Permit2 decides which app may use it.' });
      } else {
        reading.action = `Send ${units}`;
        reading.amount = units;
        const contract = await isContract(client, call.to);
        checks.push(contract
          ? { state: 'warn', text: 'The recipient is a contract, not a wallet. Tokens sent to a contract may not be recoverable.' }
          : { state: 'ok', text: 'The recipient is a wallet, not a contract.' });
      }
      if (meta) checks.push({ state: 'ok', text: `Token: ${meta.symbol}, read from the contract at ${d.to}.` });
    }

    const from = signer ?? d.from;
    if (from) {
      try {
        await client.call({ account: from, to: d.to, data: d.data === '0x' ? undefined : d.data, value: BigInt(d.value) });
        const [gas, price] = await Promise.all([
          client.estimateGas({ account: from, to: d.to, data: d.data === '0x' ? undefined : d.data, value: BigInt(d.value) }),
          client.getGasPrice(),
        ]);
        checks.push({ state: 'ok', text: `It simulates cleanly from ${signer ? 'your wallet' : 'the expected signer'}. Network fee about ${Number(formatEther(gas * price)).toLocaleString('en-US', { maximumSignificantDigits: 2 })} ETH.` });
      } catch (err: any) {
        checks.push(approvalPending
          ? { state: 'info', text: 'It cannot be simulated until the approval links before it are signed. Sign those, then open this link again to check it.' }
          : { state: 'warn', text: `It would fail if sent now: ${err?.shortMessage ?? 'the simulation reverted'}.` });
      }
    } else {
      checks.push({ state: 'pending', text: 'Connect your wallet to simulate it from your address.' });
    }
  } catch {
    checks.push({ state: 'warn', text: 'Niroad could not reach Robinhood Chain to check this draft. Read the raw details below before you sign.' });
  }

  return { ...reading, checks };
}

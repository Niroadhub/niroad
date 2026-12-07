// Swaps (Uniswap v3 SwapRouter02) and Pons buys, on the bonding curve or in the graduated Uniswap v4
// pool. Mainnet only: these contracts are listed in the Uniswap and Pons docs for chain 4663, and
// neither documents a testnet deployment.
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeFunctionData, erc20Abi, getAddress, parseAbi, parseUnits, zeroAddress } from 'viem';

export const MAINNET = 4663;
export const UNISWAP = {
  router: getAddress('0xcaf681a66d020601342297493863e78c959e5cb2'),
  quoter: getAddress('0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7'),
};
export const PONS = {
  factory: getAddress('0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e'),
  // The v4 hook every pool graduated from this factory carries (Pons docs, developers/contracts).
  hook: getAddress('0xe5e702641ea86f4ae6cc3cdaed2b886f976be044'),
};
// Pons launches straight into a Uniswap v4 pool from this factory, with no curve. It is not in the Pons
// docs yet: it is an upgradeable proxy owned by the same 2-of-3 Safe as the v2 factory, and its hook names it.
export const PONS_POOL_LAUNCH = {
  factory: getAddress('0x134216de473810945cd63d6c874e7a5c42e64ced'),
  hook: getAddress('0xb496109611aafb4f4b3792fff19f7bc80e5d65cc'),
};
export const PONS_FACTORIES = [PONS, PONS_POOL_LAUNCH];
export const UNISWAP_V4 = {
  universalRouter: getAddress('0x8876789976decbfcbbbe364623c63652db8c0904'),
  quoter: getAddress('0xe202bb8dd524ee9c5e679e5b5809f7a373a982ef'),
  permit2: getAddress('0x000000000022d473030f116ddee9f6b43ac78ba3'),
};
// Pons phases: 0 on the curve, 1 swept and waiting for its pool, 2 trading on Uniswap v4.
export const PHASE = { curve: 0, swept: 1, pool: 2 };
export const FEE_TIERS = [100, 500, 3000, 10000];
// SwapRouter02 reads these as "the signer" and "the router itself".
const MSG_SENDER = '0x0000000000000000000000000000000000000001';
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
const BPS = 10_000n;

export const routerAbi = parseAbi([
  'function WETH9() view returns (address)',
  'struct ExactInputSingleParams { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }',
  'function exactInputSingle(ExactInputSingleParams params) payable returns (uint256 amountOut)',
  'function unwrapWETH9(uint256 amountMinimum) payable',
  'function multicall(uint256 deadline, bytes[] data) payable returns (bytes[] results)',
]);

export const quoterAbi = parseAbi([
  'struct QuoteExactInputSingleParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }',
  'function quoteExactInputSingle(QuoteExactInputSingleParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
]);

export const ponsFactoryAbi = parseAbi([
  'struct LaunchedToken { address token; address curve; address deployer; address creatorFeeRecipient; address pairToken; uint256 graduationThreshold; uint24 poolFee; int24 tickSpacing; uint16 creatorTaxBps; bool buybackEnabled; uint8 phase; uint256 sweptQuote; uint256 sweptTokens; uint256 sweptAt; bool exists; }',
  'function getLaunchedToken(address token) view returns (LaunchedToken)',
]);

export const ponsCurveAbi = parseAbi([
  'function buy(uint256 quoteIn, uint256 minTokensOut, address recipient) payable returns (uint256 tokensOut)',
  'function sell(uint256 tokensIn, uint256 minQuoteOut, address recipient) returns (uint256 quoteOut)',
  'function getReserves() view returns (uint256 quoteReserve, uint256 tokenReserve)',
  'function sellableTokens() view returns (uint256)',
  'function feeBps() view returns (uint256)',
  'function creatorTaxBps() view returns (uint256)',
  'function currentSnipeTaxBps(address recipient) view returns (uint256)',
  'function readyToGraduate() view returns (bool)',
]);

const poolKeyType = 'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }';
export const v4QuoterAbi = parseAbi([
  poolKeyType,
  'struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)',
]);
export const universalRouterAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);
// Drafts carry no time limit: router deadlines and Permit2 expiries are set to the largest value each accepts.
export const NO_DEADLINE = 2n ** 256n - 1n;
export const PERMIT2_NO_EXPIRY = 2 ** 48 - 1;
export const permit2Abi = parseAbi([
  'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
]);

// Universal Router command V4_SWAP, then v4 actions SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL.
export const V4_SWAP = '0x10';
export const V4_BUY_ACTIONS = '0x060c0f';
const poolKeyTuple = { type: 'tuple', components: [{ name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' }, { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }] };
// This deployment's router expects the newer struct with maxHopSlippage before hookData. The older
// layout only decodes by accident when currency0 is native ETH. 0 leaves it off; amountOutMinimum guards.
const exactInSingle = [{ type: 'tuple', components: [{ ...poolKeyTuple, name: 'poolKey' }, { name: 'zeroForOne', type: 'bool' }, { name: 'amountIn', type: 'uint128' }, { name: 'amountOutMinimum', type: 'uint128' }, { name: 'maxHopSlippage', type: 'uint256' }, { name: 'hookData', type: 'bytes' }] }];
const currencyAmount = [{ type: 'address' }, { type: 'uint256' }];

/** v4 sorts a pool's currencies by address; native ETH is the zero address, so it is always currency0. */
export function ponsPoolKey(launch, hook = PONS.hook) {
  const token = getAddress(launch.token);
  const pair = getAddress(launch.pairToken);
  const [currency0, currency1] = BigInt(pair) < BigInt(token) ? [pair, token] : [token, pair];
  return { currency0, currency1, fee: Number(launch.poolFee), tickSpacing: Number(launch.tickSpacing), hooks: hook };
}

/** One exact-input swap through the Universal Router, either direction. The router pays the signer, so there is no recipient to set. */
export function encodeV4Swap({ key, zeroForOne, amountIn, minOut, deadline }) {
  const [payCurrency, getCurrency] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];
  const params = [
    encodeAbiParameters(exactInSingle, [{ poolKey: key, zeroForOne, amountIn, amountOutMinimum: minOut, maxHopSlippage: 0n, hookData: '0x' }]),
    encodeAbiParameters(currencyAmount, [payCurrency, amountIn]),
    encodeAbiParameters(currencyAmount, [getCurrency, minOut]),
  ];
  const input = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [V4_BUY_ACTIONS, params]);
  return encodeFunctionData({ abi: universalRouterAbi, functionName: 'execute', args: [V4_SWAP, [input], BigInt(deadline)] });
}

/** Reads back what encodeV4Buy wrote, or null for any other Universal Router call. */
export const encodeV4Buy = encodeV4Swap;

export function decodeV4Buy(data) {
  try {
    const { args } = decodeFunctionData({ abi: universalRouterAbi, data });
    const [commands, inputs, deadline] = args;
    if (commands !== V4_SWAP || inputs.length !== 1) return null;
    const [actions, params] = decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], inputs[0]);
    if (actions !== V4_BUY_ACTIONS || params.length !== 3) return null;
    const [swap] = decodeAbiParameters(exactInSingle, params[0]);
    const [settleCurrency, settleAmount] = decodeAbiParameters(currencyAmount, params[1]);
    const [takeCurrency, takeMin] = decodeAbiParameters(currencyAmount, params[2]);
    return { ...swap, settleCurrency, settleAmount, takeCurrency, takeMin, deadline };
  } catch {
    return null;
  }
}

export function requireMainnet(chainId, what) {
  if (chainId !== MAINNET) {
    throw new Error(`${what} works on Robinhood Chain mainnet only. Niroad knows of no ${what === 'Swapping' ? 'Uniswap' : 'Pons'} deployment on the testnet.`);
  }
}

export function slippageBps(percent) {
  const bps = Math.round(Number(percent ?? 1) * 100);
  if (!Number.isFinite(bps) || bps < 1 || bps > 500) throw new Error('slippagePercent must be between 0.01 and 5.');
  return BigInt(bps);
}

const floor = (amount, bps) => (amount * (BPS - bps)) / BPS;

async function assetInfo(client, asset) {
  if (asset === 'ETH') return { symbol: 'ETH', decimals: 18 };
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address: asset, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: asset, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  return { symbol, decimals };
}

/** Allowance the spender already has from `from`, or null when no signer is known. */
async function allowanceOf(client, token, from, spender) {
  if (!from) return null;
  return client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [getAddress(from), spender] });
}

function approval(token, spender, amount) {
  return { to: getAddress(token), valueWei: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] }) };
}

/**
 * Quotes every Uniswap v3 fee tier and builds a SwapRouter02 multicall with no time limit unless `deadline` is given.
 * tokenIn / tokenOut are "ETH" or a token address. Output always goes to whoever signs.
 */
export async function planSwap(client, { tokenIn, tokenOut, amount, slippagePercent, from, deadline }) {
  const slip = slippageBps(slippagePercent);
  if (tokenIn === tokenOut) throw new Error('tokenIn and tokenOut are the same.');
  const weth = getAddress(await client.readContract({ address: UNISWAP.router, abi: routerAbi, functionName: 'WETH9' }));
  const inAddr = tokenIn === 'ETH' ? weth : getAddress(tokenIn);
  const outAddr = tokenOut === 'ETH' ? weth : getAddress(tokenOut);
  if (inAddr === outAddr) throw new Error('Wrapping ETH is not a swap. Ask for a transfer or a call to WETH instead.');
  const [inInfo, outInfo] = await Promise.all([assetInfo(client, tokenIn), assetInfo(client, tokenOut)]);
  const amountIn = parseUnits(amount, inInfo.decimals);
  if (amountIn === 0n) throw new Error('amount must be more than zero.');

  const quotes = await Promise.all(FEE_TIERS.map(async (fee) => {
    try {
      const { result } = await client.simulateContract({
        address: UNISWAP.quoter,
        abi: quoterAbi,
        functionName: 'quoteExactInputSingle',
        args: [{ tokenIn: inAddr, tokenOut: outAddr, amountIn, fee, sqrtPriceLimitX96: 0n }],
      });
      return { fee, out: result[0] };
    } catch {
      return null;
    }
  }));
  const best = quotes.filter((q) => q && q.out > 0n).sort((a, b) => (b.out > a.out ? 1 : -1))[0];
  if (!best) throw new Error(`No Uniswap v3 pool on Robinhood Chain quotes ${inInfo.symbol} to ${outInfo.symbol}.`);
  const minOut = floor(best.out, slip);

  const swap = encodeFunctionData({
    abi: routerAbi,
    functionName: 'exactInputSingle',
    args: [{
      tokenIn: inAddr,
      tokenOut: outAddr,
      fee: best.fee,
      recipient: tokenOut === 'ETH' ? ADDRESS_THIS : MSG_SENDER,
      amountIn,
      amountOutMinimum: minOut,
      sqrtPriceLimitX96: 0n,
    }],
  });
  const calls = tokenOut === 'ETH' ? [swap, encodeFunctionData({ abi: routerAbi, functionName: 'unwrapWETH9', args: [minOut] })] : [swap];
  const data = encodeFunctionData({ abi: routerAbi, functionName: 'multicall', args: [BigInt(deadline ?? NO_DEADLINE), calls] });

  let approve = null;
  if (tokenIn !== 'ETH') {
    const allowed = await allowanceOf(client, inAddr, from, UNISWAP.router);
    if (allowed === null || allowed < amountIn) approve = approval(inAddr, UNISWAP.router, amountIn);
  }

  return {
    tx: { to: UNISWAP.router, valueWei: tokenIn === 'ETH' ? amountIn : 0n, data },
    approve,
    approveKnown: tokenIn === 'ETH' || !!from,
    summary: `swap ${amount} ${inInfo.symbol} for at least ${fmt(minOut, outInfo.decimals)} ${outInfo.symbol}`,
    quote: { fee: best.fee, out: fmt(best.out, outInfo.decimals), min: fmt(minOut, outInfo.decimals), symbol: outInfo.symbol, inSymbol: inInfo.symbol },
  };
}

/** Same integer math as the curve (Pons docs, developers/trading). */
export function quotePonsBuy({ quoteIn, quoteReserve, tokenReserve, feeBps, creatorTaxBps, snipeBps, sellable }) {
  const maxSnipe = BPS - feeBps - creatorTaxBps - 100n;
  const snipe = snipeBps > maxSnipe ? maxSnipe : snipeBps;
  const fees = (quoteIn * feeBps) / BPS + (quoteIn * creatorTaxBps) / BPS + (quoteIn * snipe) / BPS;
  const net = quoteIn - fees;
  let tokensOut = (net * tokenReserve) / (quoteReserve + net);
  const partial = tokensOut > sellable;
  if (partial) tokensOut = sellable;
  return { tokensOut, partial, fees };
}

/** The curve's sell math (Pons docs, developers/trading): fees come off the quote paid out, and there is no snipe tax. */
export function quotePonsSell({ tokensIn, quoteReserve, tokenReserve, feeBps, creatorTaxBps }) {
  const gross = (tokensIn * quoteReserve) / (tokenReserve + tokensIn);
  const fees = (gross * feeBps) / BPS + (gross * creatorTaxBps) / BPS;
  return { quoteOut: gross - fees, fees };
}

/** Asks each known Pons factory for the token's launch. Returns the launch and the factory's hook, or null. */
export async function findPonsLaunch(client, token) {
  for (const stack of PONS_FACTORIES) {
    const launch = await client.readContract({ address: stack.factory, abi: ponsFactoryAbi, functionName: 'getLaunchedToken', args: [getAddress(token)] }).catch(() => null);
    if (launch?.exists) return { launch: { ...launch, token: getAddress(token) }, factory: stack.factory, hook: stack.hook };
  }
  return null;
}

/** Buys a Pons launch on its bonding curve, before graduation. The buyer must be named: the curve sends to `recipient`. */
export async function planPonsBuy(client, { token, amount, slippagePercent, from, deadline }) {
  const slip = slippageBps(slippagePercent);
  const found = await findPonsLaunch(client, token);
  if (!found) {
    throw new Error('This token was not launched by a Pons factory Niroad knows: the v2 factory or the newer pool launch factory. Older Pons stacks are not supported.');
  }
  const { launch, hook } = found;
  if (launch.phase === PHASE.swept) throw new Error('This curve sold out and its Uniswap v4 pool is not open yet. Pons usually opens it within a few dozen blocks. Try again in a minute.');
  if (launch.phase === PHASE.pool) return planPonsPoolBuy(client, { launch, hook, amount, slip, from, deadline });
  if (launch.phase !== PHASE.curve) throw new Error('This launch is in a recovery state on Pons. Niroad will not draft a buy for it.');
  const curve = getAddress(launch.curve);
  const read = (functionName, args) => client.readContract({ address: curve, abi: ponsCurveAbi, functionName, args });
  const recipient = getAddress(from);
  const [ready, reserves, sellable, feeBps, creatorTaxBps, snipeBps] = await Promise.all([
    read('readyToGraduate'), read('getReserves'), read('sellableTokens'), read('feeBps'), read('creatorTaxBps'), read('currentSnipeTaxBps', [recipient]),
  ]);
  if (ready || sellable === 0n) throw new Error('This curve is sold out and waiting to graduate. Buys are closed until it moves to Uniswap v4.');

  const ethPair = launch.pairToken === zeroAddress;
  const pay = ethPair ? 'ETH' : getAddress(launch.pairToken);
  const [payInfo, tokenInfo] = await Promise.all([assetInfo(client, pay), assetInfo(client, getAddress(token))]);
  const quoteIn = parseUnits(amount, payInfo.decimals);
  if (quoteIn === 0n) throw new Error('amount must be more than zero.');
  const q = quotePonsBuy({ quoteIn, quoteReserve: reserves[0], tokenReserve: reserves[1], feeBps, creatorTaxBps, snipeBps, sellable });
  const minOut = floor(q.tokensOut, slip);
  const data = encodeFunctionData({ abi: ponsCurveAbi, functionName: 'buy', args: [quoteIn, minOut, recipient] });

  let approve = null;
  if (!ethPair) {
    const allowed = await allowanceOf(client, pay, recipient, curve);
    if (allowed < quoteIn) approve = approval(pay, curve, quoteIn);
  }

  return {
    tx: { to: curve, valueWei: ethPair ? quoteIn : 0n, data },
    approve,
    approveKnown: true,
    venue: 'curve',
    summary: `buy at least ${fmt(minOut, tokenInfo.decimals)} ${tokenInfo.symbol} for ${amount} ${payInfo.symbol} on the Pons curve`,
    quote: {
      out: fmt(q.tokensOut, tokenInfo.decimals),
      min: fmt(minOut, tokenInfo.decimals),
      symbol: tokenInfo.symbol,
      paySymbol: payInfo.symbol,
      partial: q.partial,
      taxBps: Number(feeBps + creatorTaxBps + (snipeBps > 0n ? snipeBps : 0n)),
    },
  };
}

/** Buys a graduated Pons token in its Uniswap v4 pool through the Universal Router. */
async function planPonsPoolBuy(client, { launch, hook, amount, slip, from, deadline }) {
  const token = getAddress(launch.token);
  const ethPair = launch.pairToken === zeroAddress;
  const pay = ethPair ? 'ETH' : getAddress(launch.pairToken);
  const [payInfo, tokenInfo] = await Promise.all([assetInfo(client, pay), assetInfo(client, token)]);
  const amountIn = parseUnits(amount, payInfo.decimals);
  if (amountIn === 0n) throw new Error('amount must be more than zero.');
  const key = ponsPoolKey(launch, hook);
  const zeroForOne = key.currency0 === getAddress(launch.pairToken);
  let out;
  try {
    const { result } = await client.simulateContract({
      address: UNISWAP_V4.quoter,
      abi: v4QuoterAbi,
      functionName: 'quoteExactInputSingle',
      args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: '0x' }],
    });
    out = result[0];
  } catch {
    throw new Error(`The Uniswap v4 pool for ${tokenInfo.symbol} did not quote this buy. It may be too large for the pool.`);
  }
  if (out === 0n) throw new Error(`The Uniswap v4 pool for ${tokenInfo.symbol} quotes nothing for this amount.`);
  const minOut = floor(out, slip);
  const data = encodeV4Buy({ key, zeroForOne, amountIn, minOut, deadline: deadline ?? NO_DEADLINE });

  // An ERC-20 pair is paid through Permit2: the token approves Permit2, then Permit2 lets the router
  // pull this exact amount. The buy uses it up.
  const approvals = ethPair ? [] : await permit2Approvals(client, { token: pay, owner: from, amount: amountIn, label: `${amount} ${payInfo.symbol}`, what: 'buy' });

  return {
    tx: { to: UNISWAP_V4.universalRouter, valueWei: ethPair ? amountIn : 0n, data },
    approvals,
    approveKnown: true,
    venue: 'pool',
    summary: `buy at least ${fmt(minOut, tokenInfo.decimals)} ${tokenInfo.symbol} for ${amount} ${payInfo.symbol} in its Uniswap v4 pool`,
    quote: {
      out: fmt(out, tokenInfo.decimals),
      min: fmt(minOut, tokenInfo.decimals),
      symbol: tokenInfo.symbol,
      paySymbol: payInfo.symbol,
      partial: false,
      taxBps: 100 + Number(launch.creatorTaxBps),
    },
  };
}

/** The approvals a Universal Router trade paid in a token needs: the token to Permit2, then Permit2 to the router, each for the exact amount. */
async function permit2Approvals(client, { token, owner, amount, label, what }) {
  const approvals = [];
  const signer = getAddress(owner);
  const erc = await allowanceOf(client, token, signer, UNISWAP_V4.permit2);
  if (erc < amount) approvals.push({ ...approval(token, UNISWAP_V4.permit2, amount), note: `Lets Permit2 move ${label} for the ${what} in the last link.` });
  const [p2Amount, p2Expiry] = await client.readContract({ address: UNISWAP_V4.permit2, abi: permit2Abi, functionName: 'allowance', args: [signer, token, UNISWAP_V4.universalRouter] });
  if (p2Amount < amount || Number(p2Expiry) <= Math.floor(Date.now() / 1000)) {
    approvals.push({
      to: UNISWAP_V4.permit2,
      valueWei: 0n,
      data: encodeFunctionData({ abi: permit2Abi, functionName: 'approve', args: [getAddress(token), UNISWAP_V4.universalRouter, amount, PERMIT2_NO_EXPIRY] }),
      note: `Lets the Uniswap router take ${label} through Permit2. The ${what} uses it up.`,
    });
  }
  return approvals;
}

/**
 * Sells a Pons launch back for its pair asset: into the bonding curve while it is open, or in its Uniswap v4
 * pool. The seller must be named: the curve pays `recipient`, and the balance and approvals are read for it.
 */
export async function planPonsSell(client, { token, amount, slippagePercent, from, deadline }) {
  const slip = slippageBps(slippagePercent);
  const found = await findPonsLaunch(client, token);
  if (!found) {
    throw new Error('This token was not launched by a Pons factory Niroad knows: the v2 factory or the newer pool launch factory. Older Pons stacks are not supported.');
  }
  const { launch, hook } = found;
  const seller = getAddress(from);
  const tokenAddr = getAddress(launch.token);
  const ethPair = launch.pairToken === zeroAddress;
  const pay = ethPair ? 'ETH' : getAddress(launch.pairToken);
  const [tokenInfo, getInfo, balance] = await Promise.all([
    assetInfo(client, tokenAddr),
    assetInfo(client, pay),
    client.readContract({ address: tokenAddr, abi: erc20Abi, functionName: 'balanceOf', args: [seller] }),
  ]);
  const tokensIn = parseUnits(amount, tokenInfo.decimals);
  if (tokensIn === 0n) throw new Error('amount must be more than zero.');
  if (balance < tokensIn) throw new Error(`${seller} holds ${fmt(balance, tokenInfo.decimals)} ${tokenInfo.symbol}, less than the ${amount} to sell.`);

  if (launch.phase === PHASE.swept) throw new Error('This curve sold out and its Uniswap v4 pool is not open yet. Selling resumes in the pool. Try again in a minute.');
  if (launch.phase === PHASE.pool) {
    const key = ponsPoolKey(launch, hook);
    const zeroForOne = key.currency0 === tokenAddr;
    let out;
    try {
      const { result } = await client.simulateContract({
        address: UNISWAP_V4.quoter,
        abi: v4QuoterAbi,
        functionName: 'quoteExactInputSingle',
        args: [{ poolKey: key, zeroForOne, exactAmount: tokensIn, hookData: '0x' }],
      });
      out = result[0];
    } catch {
      throw new Error(`The Uniswap v4 pool for ${tokenInfo.symbol} did not quote this sell. It may be too large for the pool.`);
    }
    if (out === 0n) throw new Error(`The Uniswap v4 pool for ${tokenInfo.symbol} quotes nothing for this amount.`);
    const minOut = floor(out, slip);
    return {
      tx: { to: UNISWAP_V4.universalRouter, valueWei: 0n, data: encodeV4Swap({ key, zeroForOne, amountIn: tokensIn, minOut, deadline: deadline ?? NO_DEADLINE }) },
      approvals: await permit2Approvals(client, { token: tokenAddr, owner: seller, amount: tokensIn, label: `${amount} ${tokenInfo.symbol}`, what: 'sell' }),
      approveKnown: true,
      venue: 'pool',
      summary: `sell ${amount} ${tokenInfo.symbol} for at least ${fmt(minOut, getInfo.decimals)} ${getInfo.symbol} in its Uniswap v4 pool`,
      quote: { out: fmt(out, getInfo.decimals), min: fmt(minOut, getInfo.decimals), symbol: getInfo.symbol, sellSymbol: tokenInfo.symbol, taxBps: 100 + Number(launch.creatorTaxBps) },
    };
  }
  if (launch.phase !== PHASE.curve) throw new Error('This launch is in a recovery state on Pons. Niroad will not draft a sell for it.');

  const curve = getAddress(launch.curve);
  const read = (functionName) => client.readContract({ address: curve, abi: ponsCurveAbi, functionName });
  const [ready, reserves, feeBps, creatorTaxBps] = await Promise.all([read('readyToGraduate'), read('getReserves'), read('feeBps'), read('creatorTaxBps')]);
  if (ready) throw new Error('This curve is sold out and waiting to graduate. Sells are closed until it opens in its Uniswap v4 pool.');
  const q = quotePonsSell({ tokensIn, quoteReserve: reserves[0], tokenReserve: reserves[1], feeBps, creatorTaxBps });
  if (q.quoteOut <= 0n) throw new Error(`The curve pays nothing for ${amount} ${tokenInfo.symbol}.`);
  const minOut = floor(q.quoteOut, slip);
  const allowed = await allowanceOf(client, tokenAddr, seller, curve);
  return {
    tx: { to: curve, valueWei: 0n, data: encodeFunctionData({ abi: ponsCurveAbi, functionName: 'sell', args: [tokensIn, minOut, seller] }) },
    approvals: allowed < tokensIn ? [{ ...approval(tokenAddr, curve, tokensIn), note: `Lets the Pons curve take the ${amount} ${tokenInfo.symbol} you sell in the last link.` }] : [],
    approveKnown: true,
    venue: 'curve',
    summary: `sell ${amount} ${tokenInfo.symbol} for at least ${fmt(minOut, getInfo.decimals)} ${getInfo.symbol} on the Pons curve`,
    quote: { out: fmt(q.quoteOut, getInfo.decimals), min: fmt(minOut, getInfo.decimals), symbol: getInfo.symbol, sellSymbol: tokenInfo.symbol, taxBps: Number(feeBps + creatorTaxBps) },
  };
}

function fmt(raw, decimals) {
  const s = raw.toString().padStart(decimals + 1, '0');
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, '').slice(0, 6);
  return frac ? `${whole}.${frac}` : whole;
}

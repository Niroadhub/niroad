// Swaps (Uniswap v3 SwapRouter02) and Pons bonding-curve buys. Mainnet only: these contracts
// are listed in the Uniswap and Pons docs for chain 4663, and neither documents a testnet deployment.
import { encodeFunctionData, erc20Abi, getAddress, parseAbi, parseUnits, zeroAddress } from 'viem';

export const MAINNET = 4663;
export const UNISWAP = {
  router: getAddress('0xcaf681a66d020601342297493863e78c959e5cb2'),
  quoter: getAddress('0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7'),
};
export const PONS = {
  factory: getAddress('0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e'),
};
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
  'function getReserves() view returns (uint256 quoteReserve, uint256 tokenReserve)',
  'function sellableTokens() view returns (uint256)',
  'function feeBps() view returns (uint256)',
  'function creatorTaxBps() view returns (uint256)',
  'function currentSnipeTaxBps(address recipient) view returns (uint256)',
  'function readyToGraduate() view returns (bool)',
]);

export function requireMainnet(chainId, what) {
  if (chainId !== MAINNET) {
    throw new Error(`${what} works on Robinhood Chain mainnet only. Cosign knows of no ${what === 'Swapping' ? 'Uniswap' : 'Pons'} deployment on the testnet.`);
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
 * Quotes every Uniswap v3 fee tier and builds a SwapRouter02 multicall that expires with the draft.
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
  const data = encodeFunctionData({ abi: routerAbi, functionName: 'multicall', args: [BigInt(deadline), calls] });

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

/** Buys a Pons launch on its bonding curve, before graduation. The buyer must be named: the curve sends to `recipient`. */
export async function planPonsBuy(client, { token, amount, slippagePercent, from }) {
  const slip = slippageBps(slippagePercent);
  const launch = await client.readContract({ address: PONS.factory, abi: ponsFactoryAbi, functionName: 'getLaunchedToken', args: [getAddress(token)] });
  if (!launch.exists) {
    throw new Error('This token was not launched by the current Pons v2 factory. Pons v3 launches and older stacks trade on Uniswap v4, which Cosign cannot draft yet.');
  }
  if (launch.phase !== 0) throw new Error('This token has left the Pons bonding curve and trades on Uniswap v4, which Cosign cannot draft yet.');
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

function fmt(raw, decimals) {
  const s = raw.toString().padStart(decimals + 1, '0');
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, '').slice(0, 6);
  return frac ? `${whole}.${frac}` : whole;
}

// Contracts the sign page recognises by address. Mirrors mcp/src/trade.js; sources are the
// Uniswap v3 deployment list for Robinhood Chain and the Pons developer docs (contracts page).
import { decodeAbiParameters, decodeFunctionData, getAddress, parseAbi } from 'viem';

export const MAINNET = 4663;
export const UNISWAP = {
  router: getAddress('0xcaf681a66d020601342297493863e78c959e5cb2'),
  quoter: getAddress('0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7'),
};
export const PONS_FACTORY = getAddress('0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e');
export const PONS_HOOK = getAddress('0xe5e702641ea86f4ae6cc3cdaed2b886f976be044');
// The factory that launches straight into a v4 pool, with no curve. Not in the Pons docs yet: an
// upgradeable proxy owned by the same 2-of-3 Safe as the v2 factory, and its hook names it.
export const PONS_POOL_LAUNCH_FACTORY = getAddress('0x134216de473810945cd63d6c874e7a5c42e64ced');
export const PONS_POOL_LAUNCH_HOOK = getAddress('0xb496109611aafb4f4b3792fff19f7bc80e5d65cc');
export const PONS_FACTORIES = [
  { factory: PONS_FACTORY, hook: PONS_HOOK },
  { factory: PONS_POOL_LAUNCH_FACTORY, hook: PONS_POOL_LAUNCH_HOOK },
] as const;
export const UNISWAP_V4 = {
  universalRouter: getAddress('0x8876789976decbfcbbbe364623c63652db8c0904'),
  quoter: getAddress('0xe202bb8dd524ee9c5e679e5b5809f7a373a982ef'),
  permit2: getAddress('0x000000000022d473030f116ddee9f6b43ac78ba3'),
};
export const MSG_SENDER = '0x0000000000000000000000000000000000000001';
export const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';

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
  'function readyToGraduate() view returns (bool)',
  'function getReserves() view returns (uint256 quoteReserve, uint256 tokenReserve)',
  'function sellableTokens() view returns (uint256)',
  'function feeBps() view returns (uint256)',
  'function creatorTaxBps() view returns (uint256)',
  'function currentSnipeTaxBps(address recipient) view returns (uint256)',
]);

const BPS = 10_000n;

/** The curve's own buy math (Pons docs, developers/trading). */
export function quotePonsBuy(q: { quoteIn: bigint; quoteReserve: bigint; tokenReserve: bigint; feeBps: bigint; creatorTaxBps: bigint; snipeBps: bigint; sellable: bigint }) {
  const maxSnipe = BPS - q.feeBps - q.creatorTaxBps - 100n;
  const snipe = q.snipeBps > maxSnipe ? maxSnipe : q.snipeBps;
  const net = q.quoteIn - (q.quoteIn * q.feeBps) / BPS - (q.quoteIn * q.creatorTaxBps) / BPS - (q.quoteIn * snipe) / BPS;
  const out = (net * q.tokenReserve) / (q.quoteReserve + net);
  return out > q.sellable ? q.sellable : out;
}

/** The curve's sell math (Pons docs, developers/trading): fees come off the quote paid out, and there is no snipe tax. */
export function quotePonsSell(q: { tokensIn: bigint; quoteReserve: bigint; tokenReserve: bigint; feeBps: bigint; creatorTaxBps: bigint }) {
  const gross = (q.tokensIn * q.quoteReserve) / (q.tokenReserve + q.tokensIn);
  return gross - (gross * q.feeBps) / BPS - (gross * q.creatorTaxBps) / BPS;
}

/** How far below the live quote a minimum sits, in percent. */
export function gapPercent(quote: bigint, min: bigint) {
  if (quote === 0n) return 0;
  return Number(((quote - min) * 10_000n) / quote) / 100;
}

export const v4QuoterAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)',
]);
export const universalRouterAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);
export const permit2Abi = parseAbi([
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
  'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
]);

const poolKeyTuple = { type: 'tuple', components: [{ name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' }, { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }] } as const;
const exactInSingle = [{ type: 'tuple', components: [{ ...poolKeyTuple, name: 'poolKey' }, { name: 'zeroForOne', type: 'bool' }, { name: 'amountIn', type: 'uint128' }, { name: 'amountOutMinimum', type: 'uint128' }, { name: 'maxHopSlippage', type: 'uint256' }, { name: 'hookData', type: 'bytes' }] }] as const;
const currencyAmount = [{ type: 'address' }, { type: 'uint256' }] as const;

export type PoolKey = { currency0: `0x${string}`; currency1: `0x${string}`; fee: number; tickSpacing: number; hooks: `0x${string}` };
export type V4Buy = { poolKey: PoolKey; zeroForOne: boolean; amountIn: bigint; amountOutMinimum: bigint; settleCurrency: `0x${string}`; settleAmount: bigint; takeCurrency: `0x${string}`; takeMin: bigint; deadline: bigint };

/** One V4_SWAP command with SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL: the only router call Niroad drafts. */
export function decodeV4Buy(data: `0x${string}`): V4Buy | null {
  try {
    const { args } = decodeFunctionData({ abi: universalRouterAbi, data });
    const [commands, inputs, deadline] = args;
    if (commands !== '0x10' || inputs.length !== 1) return null;
    const [actions, params] = decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], inputs[0]);
    if (actions !== '0x060c0f' || params.length !== 3) return null;
    const [swap] = decodeAbiParameters(exactInSingle, params[0]);
    const [settleCurrency, settleAmount] = decodeAbiParameters(currencyAmount, params[1]);
    const [takeCurrency, takeMin] = decodeAbiParameters(currencyAmount, params[2]);
    return { poolKey: swap.poolKey as PoolKey, zeroForOne: swap.zeroForOne, amountIn: swap.amountIn, amountOutMinimum: swap.amountOutMinimum, settleCurrency, settleAmount, takeCurrency, takeMin, deadline };
  } catch {
    return null;
  }
}

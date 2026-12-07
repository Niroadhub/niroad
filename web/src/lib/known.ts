// Contracts the sign page recognises by address. Mirrors mcp/src/trade.js; sources are the
// Uniswap v3 deployment list for Robinhood Chain and the Pons developer docs (contracts page).
import { getAddress, parseAbi } from 'viem';

export const MAINNET = 4663;
export const UNISWAP = {
  router: getAddress('0xcaf681a66d020601342297493863e78c959e5cb2'),
  quoter: getAddress('0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7'),
};
export const PONS_FACTORY = getAddress('0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e');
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

/** How far below the live quote a minimum sits, in percent. */
export function gapPercent(quote: bigint, min: bigint) {
  if (quote === 0n) return 0;
  return Number(((quote - min) * 10_000n) / quote) / 100;
}

// Evidence behind the trades Cosign drafts. Every number here comes from `npm run check:chain` in mcp/.
const UNISWAP_DEPLOYMENTS = 'https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments';
const PONS_CONTRACTS = 'https://pons-labs-llc.mintlify.site/developers/contracts';

export const contracts = [
  {
    name: 'Uniswap SwapRouter02',
    address: '0xCaf681a66D020601342297493863E78C959E5cb2',
    use: 'Every swap draft is a call to this router.',
    source: { label: 'Uniswap v3 deployments, Robinhood Chain', href: UNISWAP_DEPLOYMENTS },
  },
  {
    name: 'Uniswap QuoterV2',
    address: '0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7',
    use: 'Prices each swap before the draft is written, and again on the sign page.',
    source: { label: 'Uniswap v3 deployments, Robinhood Chain', href: UNISWAP_DEPLOYMENTS },
  },
  {
    name: 'WETH',
    address: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
    use: 'The ETH side of every pool. The router reports the same address from WETH9().',
    source: { label: 'Pons developer docs, contracts', href: PONS_CONTRACTS },
  },
  {
    name: 'Pons v2 factory',
    address: '0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e',
    use: 'Cosign asks it which curve belongs to a token before drafting a Pons buy.',
    source: { label: 'Pons developer docs, contracts', href: PONS_CONTRACTS },
  },
];

export const lastCheck = {
  block: '132161099',
  at: '2026-12-07T09:47:22Z',
  runs: [
    {
      title: 'Swap 0.001 ETH for PONS',
      detail: 'Uniswap v3, 0.3% pool',
      rows: [
        ['Quote', '14.698066 PONS'],
        ['Router returned', '14.698066 PONS'],
        ['Minimum in the draft', '14.551086 PONS'],
      ],
    },
    {
      title: 'Buy 0.0005 ETH of a Pons launch on its curve',
      detail: 'ncuesanAI, still on its bonding curve at that block',
      rows: [
        ['Quote', '282,529.786224 tokens'],
        ['Curve returned', '282,529.786224 tokens'],
      ],
    },
  ],
  passed: [
    'Chain id is 4663',
    'SwapRouter02, QuoterV2 and the Pons v2 factory have code at their addresses',
    'SwapRouter02.WETH9() matches the WETH in the Pons docs',
    'A swap back to ETH asks for an approval first when the wallet has none',
  ],
};

export const tests = { count: 17, files: ['server.test.js', 'trade.test.js'] };

// Real transactions signed through Cosign, added by hand: { hash, what, date }.
export const transactions: { hash: string; what: string; date: string }[] = [];

// Evidence behind the trades Niroad drafts. Every number here comes from `npm run check:chain` in mcp/.
const UNISWAP_DEPLOYMENTS = 'https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments';
const PONS_CONTRACTS = 'https://pons-labs-llc.mintlify.site/developers/contracts';
const PONS_SAFE = 'https://robinhoodchain.blockscout.com/address/0x263ed295dAFaE1d9AAdD6E56c4B6F9f38eE019Dd';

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
    use: 'Niroad asks it which curve or pool belongs to a token, and whether it has graduated, before drafting a Pons buy.',
    source: { label: 'Pons developer docs, contracts', href: PONS_CONTRACTS },
  },
  {
    name: 'Pons v2 meme hook',
    address: '0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044',
    use: 'Every graduated Pons pool carries it. The sign page refuses to vouch for a pool without it.',
    source: { label: 'Pons developer docs, contracts', href: PONS_CONTRACTS },
  },
  {
    name: 'Pons pool launch factory',
    address: '0x134216dE473810945cD63d6c874e7a5c42E64ced',
    use: 'Launches tokens straight into a Uniswap v4 pool, $NIROAD among them. Niroad asks it for a launch the v2 factory does not know. It is an upgradeable proxy.',
    source: { label: 'Not in the Pons docs yet. Read from the chain: its owner is the 2-of-3 Safe that owns the Pons v2 factory', href: PONS_SAFE },
  },
  {
    name: 'Pons pool launch hook',
    address: '0xB496109611aAFb4F4B3792fff19F7bc80e5D65Cc',
    use: 'Every pool from the pool launch factory carries it. The hook names that factory and has the same owner.',
    source: { label: 'Read from the chain: the pool opened in the $NIROAD launch transaction', href: 'https://robinhoodchain.blockscout.com/tx/0xe86499393dfe92b8d2d765858940822017981d950ed69fa4b8c81e1ba16049f8' },
  },
  {
    name: 'Uniswap Universal Router',
    address: '0x8876789976dEcBfCbBbe364623C63652db8C0904',
    use: 'Buys of graduated Pons tokens go through it, into the token\'s v4 pool.',
    source: { label: 'Pons developer docs, contracts', href: PONS_CONTRACTS },
  },
  {
    name: 'Uniswap v4 Quoter',
    address: '0xe202BB8dd524eE9C5E679e5B5809f7A373a982Ef',
    use: 'Prices each pool buy, Pons fee and creator tax included.',
    source: { label: 'Pons developer docs, contracts', href: PONS_CONTRACTS },
  },
  {
    name: 'Permit2',
    address: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    use: 'Holds the approval when a graduated pool is paid in a token rather than ETH.',
    source: { label: 'Pons developer docs, contracts', href: PONS_CONTRACTS },
  },
];

export const lastCheck = {
  block: '132441502',
  at: '2026-12-07T17:52:01Z',
  runs: [
    {
      title: 'Swap 0.001 ETH for PONS',
      detail: 'Uniswap v3, 0.3% pool',
      block: '132441502',
      rows: [
        ['Quote', '14.033754 PONS'],
        ['Router returned', '14.033754 PONS'],
        ['Minimum in the draft', '13.893416 PONS'],
      ],
    },
    {
      title: 'Buy 0.0005 ETH of $NIROAD',
      detail: 'In its Uniswap v4 pool from the Pons pool launch factory, with that factory\'s hook. Quote and buy ran in the same simulated block.',
      block: '132441502',
      rows: [
        ['Quote', '244,524.827518 NIROAD'],
        ['Pool paid', '244,524.827518 NIROAD'],
        ['Minimum in the draft', '242,079.579243 NIROAD'],
      ],
    },
    {
      title: 'Sell that $NIROAD back for ETH',
      detail: 'The tokens from the buy above, sold in the same pool after the two Permit2 approvals. Quote and sell ran in the same simulated block. The round trip kept 94.09% of the ETH: 3% came off each way.',
      block: '132441502',
      rows: [
        ['Quote', '0.00047045 ETH'],
        ['Pool paid', '0.00047045 ETH'],
        ['Minimum in the draft', '0.0004657455 ETH'],
      ],
    },
    {
      title: 'Buy 0.0005 ETH of a graduated Pons token',
      detail: 'HARMONIC, in its Uniswap v4 pool with the Pons hook. Quote and buy ran in the same simulated block.',
      block: '132319146',
      rows: [
        ['Quote', '1,360.036935 HARMONIC'],
        ['Pool paid', '1,360.036935 HARMONIC'],
        ['Minimum in the draft', '1,346.436565 HARMONIC'],
      ],
    },
    {
      title: 'Buy 0.0005 ETH of a Pons launch on its curve',
      detail: 'ncuesanAI, still on its bonding curve at the time.',
      block: '132161099',
      rows: [
        ['Quote', '282,529.786224 tokens'],
        ['Curve returned', '282,529.786224 tokens'],
      ],
    },
  ],
  passed: [
    'Chain id is 4663',
    'SwapRouter02, QuoterV2, both Pons factories and their hooks, the Universal Router, the v4 Quoter and Permit2 all have code at their addresses',
    'The pool launch factory and its hook have the same owner as the Pons v2 factory, and the hook names that factory',
    'SwapRouter02.WETH9() matches the WETH in the Pons docs',
    'A swap back to ETH asks for an approval first when the wallet has none',
  ],
};

export const tests = { count: 31, files: ['server.test.js', 'trade.test.js', 'http.test.js'] };

// Real transactions signed through Niroad, added by hand: { hash, what, date }.
export const transactions: { hash: string; what: string; date: string }[] = [];

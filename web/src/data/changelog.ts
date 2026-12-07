// One entry per commit, newest first. `commit` is null for the newest release, which cannot name its own commit.
export type Change = { commit: string | null; date: string; time?: string; title: string; items: string[] };

export const changelog: Change[] = [
  {
    commit: null,
    date: '2026-12-07',
    title: 'Drafts no longer expire',
    items: [
      'A draft link stays open until you sign or discard it. The 30-minute limit and the expiresInMinutes input are gone from every tool.',
      'Swaps and Pons pool buys carry no deadline on chain either. The minimum in each draft still protects the price, however late you sign.',
      'A Permit2 approval for a token-paid pool buy has no end date. It covers the exact amount, and the buy uses it up.',
      'Links made before this change keep their own deadline, and the sign page warns when one has passed.',
    ],
  },
  {
    commit: '7abc7bd',
    date: '2026-12-07',
    time: '21:28',
    title: 'Connect a wallet from any page',
    items: [
      'A Connect wallet button sits in the header. It shows your address, the network, your ETH and, once the token is live, your $NIROAD.',
      'It finds every wallet extension in the browser and lets you pick one, offers to switch to Robinhood Chain, and reconnects on your next visit without a prompt.',
      'The sign page and the desk use the same connection. A draft opened while a wallet is connected is checked from your address straight away.',
      'Disconnect forgets the wallet in this browser. Niroad only ever sees the address; every transaction is still signed in your wallet.',
      'On a phone browser with no wallet, the sign page offers to open the draft in MetaMask or Coinbase Wallet, and copies the link for any other wallet.',
      'On phones the menu sits on its own row under the name and the wallet button.',
      'The receipts page shows a fresh mainnet check, at block 132319146.',
    ],
  },
  {
    commit: '99e24fd',
    date: '2026-12-07',
    time: '21:23',
    title: 'Ready for phones',
    items: [
      'Long addresses in the sign page checks wrap instead of running off the screen.',
      'Network fees read as plain decimals, not as 9.4e-7.',
      'The home page names swaps and Pons buys, not only transfers.',
    ],
  },
  {
    commit: 'd19a48a',
    date: '2026-12-07',
    time: '21:06',
    title: 'The Niroad logo',
    items: [
      'The Niroad mark now sits beside the name in the header, and it is the browser tab icon and the home screen icon.',
      'Links shared on X, Telegram and elsewhere show a new preview card with the logo and the Niroad name.',
    ],
  },
  {
    commit: '1c40141',
    date: '2026-12-07',
    time: '20:58',
    title: 'A new name: Niroad',
    items: [
      'The site, the MCP server and the token take the name Niroad. The ticker is $NIROAD, and earlier entries on this page use the new name.',
      'The tools are now niroad_draft_transfer, niroad_draft_swap, niroad_draft_pons_buy and so on, and the npm package is niroad-mcp.',
      'Settings are now NIROAD_MAX_ETH, NIROAD_ALLOW_TO, NIROAD_NETWORK, NIROAD_RPC_URL and NIROAD_SIGN_URL. Limits set under the old setting names still apply, and the NIROAD_ name wins when both are set.',
      'Desk rules saved under the old name carry over the first time the desk opens.',
      'The repository is now github.com/Niroadhub/niroad. The old address forwards to it.',
    ],
  },
  {
    commit: '19145f3',
    date: '2026-12-07',
    time: '20:47',
    title: 'A new address',
    items: ['The site moved to niroad.netlify.app. Draft links from the MCP server point there.'],
  },
  {
    commit: '8dbdb8f',
    date: '2026-12-07',
    time: '20:20',
    title: 'The code is public',
    items: [
      'The code went public on GitHub. The footer links to it, and every commit code on this page opens its commit.',
    ],
  },
  {
    commit: '14774ca',
    date: '2026-12-07',
    time: '17:58',
    title: 'Buy Pons tokens after they graduate',
    items: [
      'niroad_draft_pons_buy now follows a token past graduation: on the curve before, in its Uniswap v4 pool after, through the Universal Router.',
      'A pool paid in a token rather than ETH comes with its Permit2 approvals, each for the exact amount and only until the draft expires.',
      'The sign page reads v4 buys and Permit2 approvals: it confirms the pool on the Pons factory, checks the Pons hook, and re-prices the buy with the v4 Quoter.',
      'The mainnet check now simulates a buy in a graduated pool, with the quote and the buy in one simulated block.',
    ],
  },
  {
    commit: '06c4783',
    date: '2026-12-07',
    time: '17:31',
    title: 'The private key line, voided',
    items: ['The dark band on the home page now shows the agent setup form Niroad uses, with its Private key field struck through and stamped void.'],
  },
  {
    commit: '2d20e4d',
    date: '2026-12-07',
    time: '17:08',
    title: 'A balanced statement band',
    items: ['The private-key statement pairs with a paper card instead of sitting alone on the left.'],
  },
  {
    commit: '571bd23',
    date: '2026-12-07',
    time: '16:58',
    title: 'Token, Changelog and Receipts pages',
    items: [
      'A token page with the launch record, what holding $NIROAD does and does not do, and how a Pons v2 launch works.',
      'This changelog, written from the commit history.',
      'A receipts page listing every contract Niroad trusts, where each address came from, and the mainnet checks.',
      'The menu is now Docs, Token, Desk and Sign a draft. Changelog and Receipts sit in the footer.',
    ],
  },
  {
    commit: 'b20582a',
    date: '2026-12-07',
    time: '16:49',
    title: 'In-page links work after the first jump',
    items: [
      'The docs contents list scrolled once and then stopped responding. Every link now scrolls and moves focus to its section.',
      'The mainnet check prints the block it ran against.',
    ],
  },
  {
    commit: 'bd50950',
    date: '2026-12-07',
    time: '16:33',
    title: 'Swaps and Pons buys checked against mainnet',
    items: [
      'A read-only script simulates a swap and a Pons buy on Robinhood Chain and compares the result with the quote. It sends nothing.',
      'The site and the MCP server fall back to a public dRPC endpoint when the official RPC does not answer.',
    ],
  },
  {
    commit: 'd5c43d4',
    date: '2026-12-07',
    time: '16:18',
    title: 'Swaps, Pons curve buys and the desk',
    items: [
      'Two new tools: niroad_draft_swap for Uniswap v3 and niroad_draft_pons_buy for launches still on their bonding curve.',
      'The sign page re-prices every swap and Pons buy before you sign, and warns when the minimum sits far below the quote.',
      'The desk: signing rules and an opt-in history, kept in your browser.',
    ],
  },
  {
    commit: '1aa7188',
    date: '2026-12-07',
    time: '15:54',
    title: 'Poster hero and form-style docs',
    items: ['A new home hero, docs laid out like the draft sheet, and clearer empty, loading and error states.'],
  },
  {
    commit: '9e364ab',
    date: '2026-12-07',
    time: '13:24',
    title: 'Hands-on demo and token record',
    items: ['A demo on the home page that turns a typed request into a draft you can read.', 'The token record, blank until launch.'],
  },
  {
    commit: 'c2255f7',
    date: '2026-12-07',
    time: '12:58',
    title: 'First version',
    items: [
      'The MCP server with five tools: transfers, contract calls, balances, reading a draft back and the network.',
      'The sign page and the docs.',
    ],
  },
];

// Assumptions the owner must confirm or replace:
// - url: the Netlify domain is a guess until the first deploy.
// - github / x: empty until the accounts exist; empty links are hidden, never shown dead.
// - network RPC and explorer: taken from public docs; verify before launch.

export const site = {
  name: 'Niroad',
  ticker: '$NIROAD',
  url: 'https://niroadsign.com',
  description:
    'Niroad lets Claude, Cursor or any MCP agent draft Robinhood Chain transactions. You read each draft in plain words and sign it in your own wallet.',
  github: 'https://github.com/Niroadhub/niroad',
  // The header and footer link here. Leave it empty to show "coming soon" in the footer instead.
  x: 'https://x.com/niroadhub',
  npmPackage: 'niroad-mcp',
  // Flip to true after `npm publish`; the install blocks switch to npx.
  npmPublished: false,
};

export const networks = {
  4663: {
    id: 4663,
    name: 'Robinhood Chain',
    rpc: 'https://rpc.mainnet.chain.robinhood.com',
    // Keyless public endpoint from dRPC, tried when the official RPC does not answer.
    fallbackRpc: 'https://robinhood.drpc.org',
    explorer: 'https://robinhoodchain.blockscout.com',
  },
  46630: {
    id: 46630,
    name: 'Robinhood Chain Testnet',
    rpc: 'https://rpc.testnet.chain.robinhood.com',
    explorer: 'https://explorer.testnet.chain.robinhood.com',
  },
} as const;

export type NetworkId = keyof typeof networks;

export const token = {
  contract: '0x9F3F9cbD3A2b8afc90C850CdAC541C9D24d472Cc' as string | null,
  // The token's own page on Pons, once it exists. The Buy button stays disabled until then.
  ponsUrl: 'https://ponsfamily.com/launchpad/0x9f3f9cbd3a2b8afc90c850cdac541c9d24d472cc' as string | null,
  // Creator fee as set in the Pons form, e.g. '1%'. Shown only when filled in.
  creatorFee: '2%' as string | null,
  // Least $NIROAD a wallet holds to use the desk, as a decimal string, e.g. '100000'. While null, or
  // before the contract is set, the desk is open to everyone.
  holderMin: null as string | null,
  // Launch settings from the Pons form. Each stays blank on the site until it is filled in here.
  pair: 'ETH' as string | null,
  creatorBuy: '0.02 ETH for 11,701,141 NIROAD' as string | null,
  buyback: false as boolean | null,
  launchpad: 'Pons',
  launchpadDocs: 'https://pons-labs-llc.mintlify.site/protocol/bonding-curve',
  // The Pons factory that launched it: newer than v2 and not in the Pons docs yet. Read from the chain.
  factory: '0x134216dE473810945cD63d6c874e7a5c42E64ced',
  launchpadUrl: 'https://ponsfamily.com',
};

export const tools = [
  {
    name: 'niroad_draft_transfer',
    does: 'Sends ETH, USDG or any ERC-20 token, stock tokens included.',
    yousee: 'The amount, the token symbol read from the chain, and who receives it.',
  },
  {
    name: 'niroad_draft_call',
    does: 'Calls any contract from a function signature, such as an approval.',
    yousee: 'The decoded function and its arguments. Unlimited approvals are flagged in red.',
  },
  {
    name: 'niroad_draft_swap',
    does: 'Swaps ETH, USDG or a stock token on Uniswap v3. Quotes every pool and sets a minimum output.',
    yousee: 'What you pay, the least you get back, and the live Uniswap quote next to it.',
  },
  {
    name: 'niroad_draft_pons_buy',
    does: 'Buys a Pons launch, on its bonding curve or in its Uniswap v4 pool. Paid in ETH or its stock-token pair.',
    yousee: 'The curve or pool, confirmed on the Pons factory, the price after fees, and who receives the tokens.',
  },
  {
    name: 'niroad_draft_pons_sell',
    does: 'Sells a Pons launch back for ETH or its stock-token pair, on its bonding curve or in its Uniswap v4 pool.',
    yousee: 'What you sell, the least you get back after fees, the approvals it needs, and who receives the proceeds.',
  },
  {
    name: 'niroad_balance',
    does: 'Reads the ETH or token balance of a wallet.',
    yousee: 'Nothing. It only reads.',
  },
  {
    name: 'niroad_read_draft',
    does: 'Decodes a draft link so the agent can check its own work.',
    yousee: 'Nothing. It only reads.',
  },
  {
    name: 'niroad_network',
    does: 'Reports the network and the spending limits you set.',
    yousee: 'Nothing. It only reads.',
  },
];

export const clauses = [
  {
    title: 'Hold your private key.',
    text: 'There is no field for one anywhere. The MCP server has no wallet of its own.',
  },
  {
    title: 'Sign or send on your behalf.',
    text: 'A transaction leaves only from your wallet, after you press Sign and approve it there.',
  },
  {
    title: 'Keep a copy of your drafts.',
    text: 'A draft lives after the # in its link. Browsers do not send that part to any server, ours included. The desk history is off until you turn it on, and stays in your browser.',
  },
  {
    title: 'Draft past the limits you set.',
    text: 'With NIROAD_MAX_ETH and NIROAD_ALLOW_TO in your config, or max_eth and allow_to in the hosted URL, the server refuses any draft outside them.',
  },
];

// The limits a user sets. The first three live in the MCP server's config, or in the URL of the hosted server,
// the last in the browser that opens the sign page.
export const limits = [
  {
    name: 'NIROAD_MAX_ETH',
    where: 'MCP config, or max_eth in the hosted URL',
    does: 'The most ETH any single draft may attach. The server refuses to write a draft above it.',
    note: 'Counts ETH only. Token amounts are not capped, so pair it with NIROAD_ALLOW_TO.',
  },
  {
    name: 'NIROAD_ALLOW_TO',
    where: 'MCP config, or allow_to in the hosted URL',
    does: 'The only wallets a transfer may go to and the only contracts a draft may call.',
    note: 'For swaps and Pons buys, list the router or the Pons contract here too.',
  },
  {
    name: 'NIROAD_NETWORK',
    where: 'MCP config, or network in the hosted URL',
    does: 'Mainnet or testnet. Set it to testnet while you try Niroad, where nothing has value.',
    note: 'Mainnet is the default.',
  },
  {
    name: 'Desk rules',
    where: 'Your browser',
    does: 'A second check on the sign page: an ETH cap, blocked and allowed addresses, and no unlimited approvals.',
    note: 'The sign page stops a draft that breaks one, whoever wrote it.',
  },
];

// What can go wrong with the trades Niroad drafts. Shown on the home page and in the terms.
export const risks = [
  {
    title: 'Prices move between the draft and your signature.',
    text: 'Every swap and Pons buy carries a minimum you will accept. Drafts do not expire, so an old link trades at the price when you sign, never below that minimum. If the price has moved past it, the transaction fails on chain and the network fee is still spent.',
  },
  {
    title: 'Small pools move a lot.',
    text: 'In a thin pool a small buy can shift the price. The sign page re-prices each trade and warns when the minimum sits far below the quote, but it cannot make a pool deeper.',
  },
  {
    title: 'Pons launches are early-stage tokens.',
    text: 'On a bonding curve every buy raises the price for the next one. In a Uniswap v4 pool, the Pons fee and any creator tax come out of each buy. Most launches go to zero.',
  },
  {
    title: 'Anyone can make a token with any name.',
    text: 'A ticker can copy a well-known one. Niroad shows the contract address in every draft and checks it matches the trade, not that the token is genuine or worth anything.',
  },
  {
    title: 'Tokenized stocks come with their issuer\'s terms.',
    text: 'Robinhood Chain carries tokens that track stocks. They are issued by others, may be limited where you live, and are not shares held at Robinhood. Niroad does not check whether you may hold them.',
  },
  {
    title: 'Approvals outlast the trade.',
    text: 'Paying with a token needs an approval first. Niroad drafts approvals for the exact amount, which the trade then uses up. An approval you sign elsewhere may be unlimited, and the desk can block those.',
  },
  {
    title: 'The software has not been audited.',
    text: 'Niroad is open source and tested against mainnet, but no outside firm has reviewed it. Read each draft before you sign, and start small.',
  },
];

export const mcpConfig = `{
  "mcpServers": {
    "niroad": {
      "command": "npx",
      "args": ["-y", "niroad-mcp"],
      "env": {
        "NIROAD_MAX_ETH": "0.1"
      }
    }
  }
}`;

export const sourceConfig = `{
  "mcpServers": {
    "niroad": {
      "command": "node",
      "args": ["/absolute/path/to/niroad/mcp/src/index.js"],
      "env": { "NIROAD_MAX_ETH": "0.1" }
    }
  }
}`;

export const installConfig = site.npmPublished ? mcpConfig : sourceConfig;

// The hosted server. Limits ride in the URL because there is no env block to put them in.
export const hostedUrl = `${site.url}/mcp?max_eth=0.1`;
export const hostedClaudeCode = `claude mcp add --transport http niroad "${hostedUrl}"`;
export const hostedCursor = `{
  "mcpServers": {
    "niroad": { "url": "${hostedUrl}" }
  }
}`;
export const hostedBridge = `{
  "mcpServers": {
    "niroad": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${hostedUrl}"]
    }
  }
}`;

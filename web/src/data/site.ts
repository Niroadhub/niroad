// Assumptions the owner must confirm or replace:
// - url: the Netlify domain is a guess until the first deploy.
// - github / x: empty until the accounts exist; empty links are hidden, never shown dead.
// - token.contract: null until the Pons launch.
// - network RPC and explorer: taken from public docs; verify before launch.

export const site = {
  name: 'Cosign',
  ticker: '$COSIGN',
  url: 'https://cosign-rh.netlify.app',
  description:
    'Cosign lets Claude, Cursor or any MCP agent draft Robinhood Chain transactions. You read each draft in plain words and sign it in your own wallet.',
  github: 'https://github.com/Niroadhub/cosign',
  x: '',
  npmPackage: 'cosign-mcp',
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
  contract: null as string | null,
  // The token's own page on Pons, once it exists. The Buy button stays disabled until then.
  ponsUrl: null as string | null,
  // Creator fee as set in the Pons form, e.g. '1%'. Shown only when filled in.
  creatorFee: null as string | null,
  // Least $COSIGN a wallet holds to use the desk, as a decimal string, e.g. '100000'. While null, or
  // before the contract is set, the desk is open to everyone.
  holderMin: null as string | null,
  // Launch settings from the Pons form. Each stays blank on the site until it is filled in here.
  pair: null as string | null,
  creatorBuy: null as string | null,
  buyback: null as boolean | null,
  launchpad: 'Pons',
  launchpadDocs: 'https://pons-labs-llc.mintlify.site/protocol/bonding-curve',
  launchpadUrl: 'https://ponsfamily.com',
};

export const tools = [
  {
    name: 'cosign_draft_transfer',
    does: 'Sends ETH, USDG or any ERC-20 token, stock tokens included.',
    yousee: 'The amount, the token symbol read from the chain, and who receives it.',
  },
  {
    name: 'cosign_draft_call',
    does: 'Calls any contract from a function signature, such as an approval.',
    yousee: 'The decoded function and its arguments. Unlimited approvals are flagged in red.',
  },
  {
    name: 'cosign_draft_swap',
    does: 'Swaps ETH, USDG or a stock token on Uniswap v3. Quotes every pool and sets a minimum output.',
    yousee: 'What you pay, the least you get back, and the live Uniswap quote next to it.',
  },
  {
    name: 'cosign_draft_pons_buy',
    does: 'Buys a Pons launch, on its bonding curve or, once graduated, in its Uniswap v4 pool. Paid in ETH or its stock-token pair.',
    yousee: 'The curve or pool, confirmed on the Pons factory, the price after fees, and who receives the tokens.',
  },
  {
    name: 'cosign_balance',
    does: 'Reads the ETH or token balance of a wallet.',
    yousee: 'Nothing. It only reads.',
  },
  {
    name: 'cosign_read_draft',
    does: 'Decodes a draft link so the agent can check its own work.',
    yousee: 'Nothing. It only reads.',
  },
  {
    name: 'cosign_network',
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
    text: 'With COSIGN_MAX_ETH and COSIGN_ALLOW_TO in your config, the server refuses any draft outside them.',
  },
];

export const mcpConfig = `{
  "mcpServers": {
    "cosign": {
      "command": "npx",
      "args": ["-y", "cosign-mcp"],
      "env": {
        "COSIGN_MAX_ETH": "0.1"
      }
    }
  }
}`;

export const sourceConfig = `{
  "mcpServers": {
    "cosign": {
      "command": "node",
      "args": ["/absolute/path/to/cosign/mcp/src/index.js"],
      "env": { "COSIGN_MAX_ETH": "0.1" }
    }
  }
}`;

export const installConfig = site.npmPublished ? mcpConfig : sourceConfig;

# niroad-mcp

An MCP server that lets an AI agent draft Robinhood Chain transactions. It holds no key and signs nothing. Each draft comes back as a link to the Niroad sign page, where you read it in plain words and sign it in your own wallet.

## Connect without installing

The same server runs at `https://niroadsign.com/mcp`. Point your MCP client at it and there is nothing to clone:

```bash
claude mcp add --transport http niroad "https://niroadsign.com/mcp?max_eth=0.1"
```

Cursor, in `mcp.json`:

```json
{ "mcpServers": { "niroad": { "url": "https://niroadsign.com/mcp?max_eth=0.1" } } }
```

Claude Desktop and claude.ai: add a custom connector with the same URL. A client that only runs stdio servers can use `npx -y mcp-remote https://niroadsign.com/mcp?max_eth=0.1`.

Settings go in the URL: `max_eth`, `allow_to` (addresses separated by commas) and `network` (`mainnet` or `testnet`). The RPC and the sign page are fixed, so a URL cannot point drafts at another site. Each IP address can make 60 requests a minute.

What your agent sends to a tool passes through a Netlify Function while the draft is written. The code keeps none of it. For each request it logs the network, the kind of request, the tool's name and the client's own name (such as `claude-code`), never arguments or addresses; Netlify keeps its standard request logs. Run the server yourself to keep all of it on your machine. The endpoint is `src/http.js`, served by `web/netlify/functions/mcp.mjs`.

## Install

Node 20 or newer.

Not on npm yet. Run it from this repository:

```bash
git clone https://github.com/Niroadhub/niroad
cd niroad/mcp
npm install
```

Then add it to your MCP client config (Claude Desktop, Cursor, or any client that runs stdio servers). Use the absolute path:

```json
{
  "mcpServers": {
    "niroad": {
      "command": "node",
      "args": ["/absolute/path/to/niroad/mcp/src/index.js"],
      "env": { "NIROAD_NETWORK": "testnet", "NIROAD_MAX_ETH": "0.1" }
    }
  }
}
```

Once it is published to npm, the config becomes `"command": "npx", "args": ["-y", "niroad-mcp"]`.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `NIROAD_NETWORK` | `mainnet` | `mainnet` (chain 4663) or `testnet` (chain 46630). Start on testnet. |
| `NIROAD_MAX_ETH` | no limit | Refuses any draft that attaches more ETH than this. Token amounts are not limited. |
| `NIROAD_ALLOW_TO` | anyone | Comma-separated addresses. Transfers may only go to these, and calls may only target these contracts. |
| `NIROAD_RPC_URL` | public RPC | Your own Robinhood Chain RPC. |
| `NIROAD_SIGN_URL` | `https://niroadsign.com/sign` | Where draft links point. Change it if you host the sign page yourself. |

Configs written before the rename from Cosign still work: each setting is also read under its old `COSIGN_` name, and the `NIROAD_` name wins when both are set.

## Tools

| Tool | Writes a draft | Inputs |
|---|---|---|
| `niroad_draft_transfer` | yes | `to`, `amount` (decimal string), optional `token`, `from`, `note` |
| `niroad_draft_call` | yes | `contract`, `signature` such as `function approve(address spender, uint256 amount)`, `args`, optional `value` in ETH, `from`, `note` |
| `niroad_draft_swap` | yes | `tokenIn`, `tokenOut` (`"ETH"` or a token contract), `amount`, optional `slippagePercent` (default 1, at most 5), `from`, `note`. Uniswap v3 SwapRouter02, mainnet only. |
| `niroad_draft_pons_buy` | yes | `token`, `amount` of the pair asset, `from` (required), optional `slippagePercent`, `note`. Pons launches from the v2 factory or the newer factory that launches straight into a Uniswap v4 pool: the bonding curve while a token is on it, the v4 pool (Universal Router, Permit2 for token pairs) once it trades there. Mainnet only. |
| `niroad_draft_pons_sell` | yes | `token`, `amount` of the token to sell, `from` (required, must hold the tokens), optional `slippagePercent`, `note`. Same Pons launches as the buy: sells into the curve (with an approval for the curve) or the v4 pool (with the two Permit2 approvals). Mainnet only. |
| `niroad_balance` | no | `address`, optional `token` |
| `niroad_read_draft` | no | `link` |
| `niroad_network` | no | none |

Token decimals are read from the chain, so `amount: "25"` on USDG means 25 USDG.

## Draft links

`<sign url>#d=<base64url JSON>`. The JSON holds `v`, `chainId`, `to`, `value` (wei, as a string), `data`, and optionally `from`, `note`, `agent`, `createdAt`. Drafts have no time limit.

Browsers never send the part after `#` to a server. Anyone who has the link can read the draft, so treat it like any other payment request.

## Tests

```bash
npm test
```

`test/http.test.js` sends requests straight to the hosted endpoint's handler: initialize, the tool list, limits read from the URL and enforced, bad settings and methods refused, and that the log holds the kind of request, the tool and the client name, never an address.

The server tests run it over stdio with the MCP SDK client: tool list, ETH transfer, unlimited approval on testnet, policy refusals, reading a draft back, tampered links, and the testnet refusal of swaps and Pons buys.

`test/trade.test.js` checks the swap and Pons call data against a stand-in chain client: fee-tier choice, minimum output, ETH in and out, approvals, the Pons curve math, the v4 pool key, Permit2 approvals and the refusals. These tests do not touch Robinhood Chain. Before you rely on swaps or Pons buys, draft a small one on mainnet and read the sign page's live quote and simulation before signing.

## Check against the chain

`npm run check:chain` makes read-only calls to Robinhood Chain mainnet: the router, quoter and Pons factory exist, the router's WETH matches, and a 0.001 ETH swap simulates through the router. It also checks both Pons factories and their hooks, the Universal Router, v4 Quoter and Permit2 have code, and that the newer factory and its hook share the v2 factory's owner. Add `-- --pons <token>` to also simulate a buy of an ETH-paired Pons launch: on its curve, or in its v4 pool (graduated or launched there), where the quote, the buy and your balance run in one simulated block and must agree. In a v4 pool it then sells the tokens it just bought, approvals included, and compares the ETH paid out with a quote from the same block. It sends nothing. Every trade is an `eth_call` from a placeholder address with its balance overridden.

Without `NIROAD_RPC_URL`, Niroad uses the official RPC and falls back to dRPC's public endpoint (`robinhood.drpc.org`) when the official one does not answer. To use your own RPC, put `NIROAD_RPC_URL=<url>` in `mcp/.env.local`. Git ignores that file. The script prints the RPC host, never the key.

## Network values

The RPC and explorer URLs in `src/network.js` come from public Robinhood Chain docs. Check them against docs.robinhood.com before you depend on them.

Contract addresses in `src/trade.js`: SwapRouter02 and QuoterV2 from Uniswap's v3 deployment list for Robinhood Chain, and the Pons v2 launch factory, meme hook, Universal Router, v4 Quoter and Permit2 from the Pons developer docs (contracts page).

The Pons pool launch factory (`0x134216dE473810945cD63d6c874e7a5c42E64ced`) and its hook (`0xB496109611aAFb4F4B3792fff19F7bc80e5D65Cc`) are not in the Pons docs yet. They come from the chain: $NIROAD was launched by that factory, the factory is an upgradeable proxy owned by the same 2-of-3 Safe as the v2 factory, and the hook names the factory and has that owner. `npm run check:chain` checks those links every run.

## License

MIT

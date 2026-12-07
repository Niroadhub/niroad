# cosign-mcp

An MCP server that lets an AI agent draft Robinhood Chain transactions. It holds no key and signs nothing. Each draft comes back as a link to the Cosign sign page, where you read it in plain words and sign it in your own wallet.

## Install

Node 20 or newer.

Not on npm yet. Run it from this repository:

```bash
git clone <your-repo-url> cosign
cd cosign/mcp
npm install
```

Then add it to your MCP client config (Claude Desktop, Cursor, or any client that runs stdio servers). Use the absolute path:

```json
{
  "mcpServers": {
    "cosign": {
      "command": "node",
      "args": ["/absolute/path/to/cosign/mcp/src/index.js"],
      "env": { "COSIGN_NETWORK": "testnet", "COSIGN_MAX_ETH": "0.1" }
    }
  }
}
```

Once it is published to npm, the config becomes `"command": "npx", "args": ["-y", "cosign-mcp"]`.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `COSIGN_NETWORK` | `mainnet` | `mainnet` (chain 4663) or `testnet` (chain 46630). Start on testnet. |
| `COSIGN_MAX_ETH` | no limit | Refuses any draft that attaches more ETH than this. Token amounts are not limited. |
| `COSIGN_ALLOW_TO` | anyone | Comma-separated addresses. Transfers may only go to these, and calls may only target these contracts. |
| `COSIGN_RPC_URL` | public RPC | Your own Robinhood Chain RPC. |
| `COSIGN_SIGN_URL` | `https://cosign-rh.netlify.app/sign` | Where draft links point. Change it if you host the sign page yourself. |

## Tools

| Tool | Writes a draft | Inputs |
|---|---|---|
| `cosign_draft_transfer` | yes | `to`, `amount` (decimal string), optional `token`, `from`, `note`, `expiresInMinutes` (default 30) |
| `cosign_draft_call` | yes | `contract`, `signature` such as `function approve(address spender, uint256 amount)`, `args`, optional `value` in ETH, `from`, `note`, `expiresInMinutes` |
| `cosign_balance` | no | `address`, optional `token` |
| `cosign_read_draft` | no | `link` |
| `cosign_network` | no | none |

Token decimals are read from the chain, so `amount: "25"` on USDG means 25 USDG.

## Draft links

`<sign url>#d=<base64url JSON>`. The JSON holds `v`, `chainId`, `to`, `value` (wei, as a string), `data`, and optionally `from`, `note`, `agent`, `createdAt`, `expiresAt`.

Browsers never send the part after `#` to a server. Anyone who has the link can read the draft, so treat it like any other payment request.

## Tests

```bash
npm test
```

Six tests run the server over stdio with the MCP SDK client: tool list, ETH transfer, unlimited approval on testnet, policy refusals, reading a draft back, and tampered links.

## Network values

The RPC and explorer URLs in `src/network.js` come from public Robinhood Chain docs. Check them against docs.robinhood.com before you depend on them.

## License

MIT

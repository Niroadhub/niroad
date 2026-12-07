# Niroad

Your agent drafts. You sign.

Niroad lets Claude, Cursor or any MCP agent draft Robinhood Chain transactions. You read each draft in plain words and sign it in your own wallet.

- Site: https://niroad.netlify.app
- Sign a draft: https://niroad.netlify.app/sign
- Docs: https://niroad.netlify.app/docs
- Contracts and mainnet checks: https://niroad.netlify.app/receipts

## How it works

1. Add the Niroad MCP server to your MCP client.
2. Ask your agent for a transaction, for example "send 20 USDG to 0x…". It replies with a Niroad link.
3. Open the link. The sign page decodes the draft, checks it against Robinhood Chain, and hands it to your wallet. You approve it there, or discard it.

## What Niroad will never do

- **Hold your private key.** There is no field for one anywhere. The MCP server has no wallet of its own.
- **Sign or send on your behalf.** A transaction leaves only from your wallet, after you press Sign and approve it there.
- **Keep a copy of your drafts.** A draft lives after the `#` in its link, and browsers do not send that part to any server.
- **Draft past the limits you set.** With `NIROAD_MAX_ETH` and `NIROAD_ALLOW_TO` in your config, the server refuses any draft outside them.

## What is in this repository

- [`mcp/`](mcp/): the MCP server. It drafts transfers, contract calls, Uniswap swaps and Pons buys, and reads balances. Install steps, settings and the full tool list are in [`mcp/README.md`](mcp/README.md).
- [`web/`](web/): the site, including the sign page at `/sign`. Astro, static output.
- [`netlify.toml`](netlify.toml): builds `web/` and sets the security headers.
- [`DESIGN.md`](DESIGN.md): the design direction for the site.

## Run it yourself

The MCP server is not on npm yet, so run it from a copy of this repository. Node 20 or newer.

```bash
git clone https://github.com/Niroadhub/niroad
cd niroad/mcp
npm install
npm test
```

Then add `mcp/src/index.js` to your MCP client config as shown in [`mcp/README.md`](mcp/README.md). Start on testnet with `NIROAD_NETWORK=testnet`.

To work on the site:

```bash
cd web
npm install
npm run dev
```

It runs at http://localhost:4321.

To check the swap and Pons buy drafts against Robinhood Chain mainnet without sending anything:

```bash
cd mcp
npm run check:chain
```

## Disclaimer

Niroad is not affiliated with Robinhood Markets, Inc. $NIROAD is a memecoin with no promised value. Nothing here is financial advice.

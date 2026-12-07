# Cosign

Your agent drafts. You sign.

Cosign has two parts:

- `mcp/`: an MCP server. Claude, Cursor or any MCP client can use it to draft transfers and contract calls on Robinhood Chain. It holds no key and sends nothing.
- `web/`: the sign page. It opens a draft link, explains it in plain words, checks it against the chain, and hands it to your own wallet to sign.

$COSIGN is the memecoin for the project. Cosign itself is free to use and does not need the token.

## Run locally

```bash
cd mcp && npm install && npm test
```

```bash
cd web && npm install && npm run dev
```

The site runs at http://localhost:4321.

## Deploy the site

`netlify.toml` at the repository root builds `web/` and publishes `web/dist`. Connect the repository in Netlify, or run `netlify deploy --prod` from the root.

If the site ends up on a different domain than `cosign-rh.netlify.app`, update it in three places:

- `web/astro.config.mjs` (`site`)
- `web/src/data/site.ts` (`site.url`)
- `mcp/src/network.js` (`DEFAULT_SIGN_URL`)

## Before launch

- Fill in `x` in `web/src/data/site.ts`. The footer shows the link only once it is set. `github` points at https://github.com/Niroadhub/cosign.
- After the token is live on Pons, put the contract address in `token.contract` in the same file.
- Check the RPC and explorer URLs against the official Robinhood Chain docs.
- After `npm publish` in `mcp/`, set `npmPublished: true` in `web/src/data/site.ts`. The install blocks on the home page and in the docs then switch to `npx`.

## Disclaimer

Cosign is not affiliated with Robinhood Markets, Inc. $COSIGN is a memecoin with no promised value. Nothing here is financial advice.

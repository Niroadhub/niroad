import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  encodeFunctionData,
  erc20Abi,
  formatEther,
  formatUnits,
  getAddress,
  isAddress,
  parseAbiItem,
  parseEther,
  parseUnits,
} from 'viem';
import { makeClient } from './network.js';
import { checkPolicy, decodeDraft, draftLink, payloadFromLink, DRAFT_VERSION } from './draft.js';
import { planPonsBuy, planPonsSell, planSwap, requireMainnet } from './trade.js';

/** Builds the Niroad MCP server for one config. The stdio entry and the hosted endpoint both use it. */
export function createServer(config, client = makeClient(config.network)) {
  const server = new McpServer({ name: 'niroad', version: '0.1.0' });

  const address = z.string().refine(isAddress, 'Must be a 0x address');
  const decimal = z.string().regex(/^\d+(\.\d+)?$/, 'Must be a decimal number written as a string, like "0.05"');

  function text(t) {
    return { content: [{ type: 'text', text: t }] };
  }
  function fail(err) {
    return { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] };
  }

  async function tokenInfo(token) {
    const [symbol, decimals] = await Promise.all([
      client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
      client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    return { symbol, decimals };
  }

  function buildDraft({ to, valueWei, data, from, subject, note }) {
    return {
      v: DRAFT_VERSION,
      chainId: config.network.id,
      to: getAddress(to),
      value: valueWei.toString(),
      data,
      ...(from ? { from: getAddress(from) } : {}),
      ...(subject ? { subject: getAddress(subject) } : {}),
      ...(note ? { note } : {}),
      agent: 'Niroad MCP',
      createdAt: Math.floor(Date.now() / 1000),
    };
  }

  function handoff(summary, draft) {
    const link = draftLink(config.signUrl, draft);
    return text(
      [
        `Draft ready: ${summary}`,
        `Network: ${config.network.name} (chain ${config.network.id})`,
        '',
        'Nothing has been sent. Give the user this link to review and sign it in their own wallet:',
        link,
      ].join('\n'),
    );
  }

  // Coerces JSON arguments into the types viem expects for each ABI parameter.
  function coerce(param, value) {
    const type = param.type;
    if (type.endsWith(']')) {
      if (!Array.isArray(value)) throw new Error(`Argument "${param.name || type}" must be an array.`);
      const inner = { ...param, type: type.slice(0, type.lastIndexOf('[')) };
      return value.map((v) => coerce(inner, v));
    }
    if (type === 'tuple') {
      return Object.fromEntries(param.components.map((c, i) => {
        const v = Array.isArray(value) ? value[i] : value[c.name];
        return [c.name, coerce(c, v)];
      }));
    }
    if (/^u?int\d*$/.test(type)) return BigInt(value);
    if (type === 'bool') return value === true || value === 'true';
    if (type === 'address') return getAddress(value);
    return value;
  }

  server.registerTool(
    'niroad_network',
    {
      title: 'Network and policy',
      description: 'Shows which Robinhood Chain network Niroad drafts for, where drafts are signed, and the spending policy the user set.',
      inputSchema: {},
    },
    async () => {
      const { network, signUrl, policy } = config;
      return text(
        [
          `Network: ${network.name}, chain id ${network.id}`,
          `RPC: ${network.rpc}`,
          `Explorer: ${network.explorer}`,
          `Sign page: ${signUrl}`,
          `Max ETH per draft: ${policy.maxEth ?? 'no limit set'}`,
          `Allowed recipients and contracts: ${policy.allowTo.length ? policy.allowTo.join(', ') : 'any'}`,
          config.hosted
            ? 'Hosted at niroadsign.com/mcp. The limits come from the server URL: add ?max_eth=0.1 or &allow_to=0x... to set them.'
            : null,
          'Niroad cannot sign or send. Every draft is signed by the user in their own wallet.',
        ]
          .filter(Boolean)
          .join('\n'),
      );
    },
  );

  server.registerTool(
    'niroad_balance',
    {
      title: 'Read a balance',
      description: 'Reads the ETH balance of an address, or its balance of an ERC-20 token (including stock tokens and USDG) when a token contract is given. Read-only.',
      inputSchema: {
        address: address.describe('Wallet to read'),
        token: address.optional().describe('ERC-20 token contract. Leave out for ETH.'),
      },
    },
    async ({ address: who, token }) => {
      try {
        if (!token) {
          const wei = await client.getBalance({ address: who });
          return text(`${who} holds ${formatEther(wei)} ETH on ${config.network.name}.`);
        }
        const [{ symbol, decimals }, raw] = await Promise.all([
          tokenInfo(token),
          client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [who] }),
        ]);
        return text(`${who} holds ${formatUnits(raw, decimals)} ${symbol} (token ${getAddress(token)}).`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'niroad_draft_transfer',
    {
      title: 'Draft a transfer',
      description:
        'Drafts a transfer of ETH, or of an ERC-20 token when "token" is given. Returns a link the user opens to review and sign. Nothing is sent by this tool.',
      inputSchema: {
        to: address.describe('Recipient'),
        amount: decimal.describe('Amount in whole units, e.g. "0.05" ETH or "25" USDG'),
        token: address.optional().describe('ERC-20 token contract. Leave out to send ETH.'),
        from: address.optional().describe('The wallet expected to sign. The sign page warns if a different wallet connects.'),
        note: z.string().max(280).optional().describe('One sentence for the user saying why you drafted this'),
      },
    },
    async ({ to, amount, token, from, note }) => {
      try {
        checkPolicy(config.policy, { valueWei: token ? 0n : parseEther(amount), counterparty: to });
        if (!token) {
          const draft = buildDraft({ to, valueWei: parseEther(amount), data: '0x', from, note });
          return handoff(`send ${amount} ETH to ${getAddress(to)}`, draft);
        }
        const { symbol, decimals } = await tokenInfo(token);
        const data = encodeFunctionData({
          abi: erc20Abi,
          functionName: 'transfer',
          args: [getAddress(to), parseUnits(amount, decimals)],
        });
        const draft = buildDraft({ to: token, valueWei: 0n, data, from, note });
        return handoff(`send ${amount} ${symbol} to ${getAddress(to)}`, draft);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'niroad_draft_call',
    {
      title: 'Draft a contract call',
      description:
        'Drafts any contract call from a human-readable function signature. Use it for approvals and for protocols Niroad has no dedicated tool for. Returns a link the user opens to review and sign. Nothing is sent by this tool.',
      inputSchema: {
        contract: address.describe('Contract to call'),
        signature: z
          .string()
          .startsWith('function ')
          .describe('Solidity signature, e.g. "function approve(address spender, uint256 amount)"'),
        args: z.array(z.any()).default([]).describe('Arguments in order. Large integers as strings, e.g. ["0xabc...", "1000000"]'),
        value: decimal.optional().describe('ETH to attach, in whole ETH. Default "0"'),
        from: address.optional().describe('The wallet expected to sign'),
        note: z.string().max(280).optional().describe('One sentence for the user saying why you drafted this'),
      },
    },
    async ({ contract, signature, args, value, from, note }) => {
      try {
        const item = parseAbiItem(signature);
        if (item.type !== 'function') throw new Error('Signature must describe a function.');
        if (item.inputs.length !== args.length) {
          throw new Error(`${item.name} takes ${item.inputs.length} arguments, got ${args.length}.`);
        }
        const typed = item.inputs.map((p, i) => coerce(p, args[i]));
        const data = encodeFunctionData({ abi: [item], functionName: item.name, args: typed });
        const valueWei = value ? parseEther(value) : 0n;
        checkPolicy(config.policy, { valueWei, counterparty: contract });
        const draft = buildDraft({ to: contract, valueWei, data, from, note });
        return handoff(`call ${item.name} on ${getAddress(contract)}`, draft);
      } catch (err) {
        return fail(err);
      }
    },
  );

  const asset = z.union([z.literal('ETH'), address]);

  // An ERC-20 spend needs an approval first. That is a second draft, signed before the trade.
  function tradeHandoff(plan, draft, { from }, extra) {
    const link = draftLink(config.signUrl, draft);
    const lines = [`Draft ready: ${plan.summary}`, ...extra, `Network: ${config.network.name} (chain ${config.network.id})`, ''];
    lines.push('Nothing has been sent.');
    const approvals = plan.approvals ?? (plan.approve ? [plan.approve] : []);
    if (approvals.length) {
      const count = approvals.length === 1 ? 'two links' : `${approvals.length + 1} links`;
      lines.push(
        plan.approveKnown
          ? `The wallet has not approved this amount yet, so there are ${count}. The user signs them in order, the trade last:`
          : 'No signer address was given, so Niroad cannot see the current approval. If the trade link fails in simulation, sign this approval first:',
        ...approvals.map((a, i) => {
          const d = buildDraft({ ...a, from, note: a.note ?? 'Approval for the trade in the last link. It covers this amount only.' });
          return `${i + 1}. Approve: ${draftLink(config.signUrl, d)}`;
        }),
        `${approvals.length + 1}. Trade: ${link}`,
      );
    } else {
      lines.push('Give the user this link to review and sign it in their own wallet:', link);
    }
    return text(lines.join('\n'));
  }

  server.registerTool(
    'niroad_draft_swap',
    {
      title: 'Draft a swap',
      description:
        'Drafts a swap on Uniswap v3 on Robinhood Chain mainnet: ETH, USDG, stock tokens or any ERC-20 with a v3 pool. Quotes every fee tier, keeps the best, and sets a minimum output from slippagePercent. The swapped tokens go to whoever signs. Returns one link, or two when an approval is needed first. Nothing is sent by this tool.',
      inputSchema: {
        tokenIn: asset.describe('"ETH" or the token contract you pay with'),
        tokenOut: asset.describe('"ETH" or the token contract you receive'),
        amount: decimal.describe('Amount of tokenIn in whole units, e.g. "0.05"'),
        slippagePercent: z.number().min(0.01).max(5).optional().describe('Most the price may move against the user before the swap reverts. Default 1'),
        from: address.optional().describe('The wallet that will sign. Lets Niroad check the current approval.'),
        note: z.string().max(280).optional().describe('One sentence for the user saying why you drafted this'),
      },
    },
    async (input) => {
      try {
        requireMainnet(config.network.id, 'Swapping');
        const plan = await planSwap(client, input);
        checkPolicy(config.policy, { valueWei: plan.tx.valueWei, counterparty: plan.tx.to });
        const draft = buildDraft({ ...plan.tx, from: input.from, note: input.note });
        return tradeHandoff(plan, draft, input, [
          `Quote: ${plan.quote.out} ${plan.quote.symbol} from the ${plan.quote.fee / 10000}% pool. Minimum after slippage: ${plan.quote.min} ${plan.quote.symbol}.`,
        ]);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'niroad_draft_pons_buy',
    {
      title: 'Draft a Pons buy',
      description:
        'Drafts a buy of a Pons launch, paying in its pair asset: ETH, or an ERC-20 such as a stock token. Works for the Pons v2 factory and the newer factory that launches straight into a Uniswap v4 pool. On the bonding curve it buys from the curve; in a pool it buys through the Universal Router. Older Pons stacks are refused. Returns one link, or more when approvals are needed first (an ERC-20 pair in the pool needs Permit2). Nothing is sent by this tool.',
      inputSchema: {
        token: address.describe('The Pons launch token to buy'),
        amount: decimal.describe('How much of the pair asset to spend, in whole units, e.g. "0.02"'),
        from: address.describe('The wallet that will sign. The tokens go here, and Niroad checks its approvals, so it is required.'),
        slippagePercent: z.number().min(0.01).max(5).optional().describe('Default 1'),
        note: z.string().max(280).optional().describe('One sentence for the user saying why you drafted this'),
      },
    },
    async (input) => {
      try {
        requireMainnet(config.network.id, 'Buying on Pons');
        const plan = await planPonsBuy(client, input);
        checkPolicy(config.policy, { valueWei: plan.tx.valueWei, counterparty: plan.tx.to });
        const draft = buildDraft({ ...plan.tx, from: input.from, subject: input.token, note: input.note });
        const where = plan.venue === 'pool' ? 'the Uniswap v4 pool, after the Pons hook takes' : 'the curve, after';
        const extra = [
          `Venue: ${plan.venue === 'pool' ? 'its Uniswap v4 pool' : 'still on its Pons bonding curve'}.`,
          `Quote: ${plan.quote.out} ${plan.quote.symbol} from ${where} ${(plan.quote.taxBps / 100).toFixed(2)}% in fees and taxes. Minimum after slippage: ${plan.quote.min} ${plan.quote.symbol}.`,
        ];
        if (plan.quote.partial) extra.push('The curve has fewer tokens left than this buy would take. It fills what is left and refunds the rest.');
        return tradeHandoff(plan, draft, input, extra);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'niroad_draft_pons_sell',
    {
      title: 'Draft a Pons sell',
      description:
        'Drafts a sell of a Pons launch token back for its pair asset: ETH, or an ERC-20 such as a stock token. Works for the Pons v2 factory and the newer factory that launches straight into a Uniswap v4 pool. On the bonding curve it sells into the curve; in a pool it sells through the Universal Router. Checks the seller holds enough first. Returns the sell link after any approvals it needs (the curve, or Permit2 then the router in a pool). Nothing is sent by this tool.',
      inputSchema: {
        token: address.describe('The Pons launch token to sell'),
        amount: decimal.describe('How many tokens to sell, in whole units, e.g. "50000"'),
        from: address.describe('The wallet that holds the tokens and will sign. The proceeds go here, so it is required.'),
        slippagePercent: z.number().min(0.01).max(5).optional().describe('Default 1'),
        note: z.string().max(280).optional().describe('One sentence for the user saying why you drafted this'),
      },
    },
    async (input) => {
      try {
        requireMainnet(config.network.id, 'Selling on Pons');
        const plan = await planPonsSell(client, input);
        checkPolicy(config.policy, { valueWei: plan.tx.valueWei, counterparty: plan.tx.to });
        const draft = buildDraft({ ...plan.tx, from: input.from, subject: input.token, note: input.note });
        const where = plan.venue === 'pool' ? 'the Uniswap v4 pool, after the Pons hook takes' : 'the curve, after';
        const extra = [
          `Venue: ${plan.venue === 'pool' ? 'its Uniswap v4 pool' : 'its Pons bonding curve'}.`,
          `Quote: ${plan.quote.out} ${plan.quote.symbol} from ${where} ${(plan.quote.taxBps / 100).toFixed(2)}% in fees and taxes. Minimum after slippage: ${plan.quote.min} ${plan.quote.symbol}.`,
        ];
        return tradeHandoff(plan, draft, input, extra);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'niroad_read_draft',
    {
      title: 'Read a draft link',
      description: 'Decodes a Niroad link back into its fields, so you can check a draft before handing it to the user.',
      inputSchema: { link: z.string().describe('A Niroad link ending in #d=...') },
    },
    async ({ link }) => {
      try {
        const d = decodeDraft(payloadFromLink(link));
        return text(
          [
            `Chain: ${d.chainId}`,
            `To: ${d.to}`,
            `Value: ${formatEther(BigInt(d.value))} ETH`,
            `Data: ${d.data === '0x' ? 'none (plain transfer)' : d.data}`,
            d.from ? `Expected signer: ${d.from}` : null,
            d.subject ? `About token: ${d.subject}` : null,
            d.note ? `Note: ${d.note}` : null,
          ]
            .filter(Boolean)
            .join('\n'),
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  return server;
}

#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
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
import { loadConfig, makeClient } from './network.js';
import { checkPolicy, decodeDraft, draftLink, payloadFromLink, DRAFT_VERSION } from './draft.js';

const config = loadConfig();
const client = makeClient(config.network);
const DEFAULT_EXPIRY_MIN = 30;

const server = new McpServer({ name: 'cosign', version: '0.1.0' });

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

function buildDraft({ to, valueWei, data, from, note, expiresInMinutes }) {
  const now = Math.floor(Date.now() / 1000);
  return {
    v: DRAFT_VERSION,
    chainId: config.network.id,
    to: getAddress(to),
    value: valueWei.toString(),
    data,
    ...(from ? { from: getAddress(from) } : {}),
    ...(note ? { note } : {}),
    agent: 'Cosign MCP',
    createdAt: now,
    expiresAt: now + Math.round((expiresInMinutes ?? DEFAULT_EXPIRY_MIN) * 60),
  };
}

function handoff(summary, draft) {
  const link = draftLink(config.signUrl, draft);
  return text(
    [
      `Draft ready: ${summary}`,
      `Network: ${config.network.name} (chain ${config.network.id})`,
      `Expires: ${new Date(draft.expiresAt * 1000).toISOString()}`,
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
  'cosign_network',
  {
    title: 'Network and policy',
    description: 'Shows which Robinhood Chain network Cosign drafts for, where drafts are signed, and the spending policy the user set.',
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
        'Cosign cannot sign or send. Every draft is signed by the user in their own wallet.',
      ].join('\n'),
    );
  },
);

server.registerTool(
  'cosign_balance',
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
  'cosign_draft_transfer',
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
      expiresInMinutes: z.number().min(1).max(1440).optional().describe('Default 30'),
    },
  },
  async ({ to, amount, token, from, note, expiresInMinutes }) => {
    try {
      checkPolicy(config.policy, { valueWei: token ? 0n : parseEther(amount), counterparty: to });
      if (!token) {
        const draft = buildDraft({ to, valueWei: parseEther(amount), data: '0x', from, note, expiresInMinutes });
        return handoff(`send ${amount} ETH to ${getAddress(to)}`, draft);
      }
      const { symbol, decimals } = await tokenInfo(token);
      const data = encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: [getAddress(to), parseUnits(amount, decimals)],
      });
      const draft = buildDraft({ to: token, valueWei: 0n, data, from, note, expiresInMinutes });
      return handoff(`send ${amount} ${symbol} to ${getAddress(to)}`, draft);
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  'cosign_draft_call',
  {
    title: 'Draft a contract call',
    description:
      'Drafts any contract call from a human-readable function signature. Use it for approvals and for protocols Cosign has no dedicated tool for. Returns a link the user opens to review and sign. Nothing is sent by this tool.',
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
      expiresInMinutes: z.number().min(1).max(1440).optional().describe('Default 30'),
    },
  },
  async ({ contract, signature, args, value, from, note, expiresInMinutes }) => {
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
      const draft = buildDraft({ to: contract, valueWei, data, from, note, expiresInMinutes });
      return handoff(`call ${item.name} on ${getAddress(contract)}`, draft);
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  'cosign_read_draft',
  {
    title: 'Read a draft link',
    description: 'Decodes a Cosign link back into its fields, so you can check a draft before handing it to the user.',
    inputSchema: { link: z.string().describe('A Cosign link ending in #d=...') },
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
          d.note ? `Note: ${d.note}` : null,
          `Expires: ${new Date(d.expiresAt * 1000).toISOString()}`,
        ]
          .filter(Boolean)
          .join('\n'),
      );
    } catch (err) {
      return fail(err);
    }
  },
);

await server.connect(new StdioServerTransport());

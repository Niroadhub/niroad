// Reads a draft against the chain and turns it into plain sentences. Nothing here trusts the
// agent's note: every field shown as fact comes from the calldata or from the chain itself.
import {
  createPublicClient,
  decodeFunctionData,
  defineChain,
  erc20Abi,
  formatEther,
  formatUnits,
  http,
  maxUint256,
  type PublicClient,
} from 'viem';
import type { Draft } from './draft';
import { networks, type NetworkId } from '../data/site';

export type Check = { state: 'ok' | 'warn' | 'pending' | 'info'; text: string };

export type Reading = {
  action: string;
  counterparty: { label: string; address: `0x${string}` };
  amount?: string;
  checks: Check[];
  canSign: boolean;
};

export function networkFor(chainId: number) {
  return (networks as Record<number, (typeof networks)[NetworkId]>)[chainId] ?? null;
}

export function chainFor(chainId: number) {
  const n = networkFor(chainId);
  if (!n) return null;
  return defineChain({
    id: n.id,
    name: n.name,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [n.rpc] } },
    blockExplorers: { default: { name: 'Explorer', url: n.explorer } },
  });
}

export function clientFor(chainId: number): PublicClient | null {
  const chain = chainFor(chainId);
  return chain ? (createPublicClient({ chain, transport: http(undefined, { timeout: 12_000 }) }) as PublicClient) : null;
}

type Decoded =
  | { kind: 'native' }
  | { kind: 'transfer'; to: `0x${string}`; raw: bigint }
  | { kind: 'approve'; spender: `0x${string}`; raw: bigint }
  | { kind: 'transferFrom'; from: `0x${string}`; to: `0x${string}`; raw: bigint }
  | { kind: 'unknown'; selector: string };

export function decodeCall(d: Draft): Decoded {
  if (d.data === '0x') return { kind: 'native' };
  try {
    const call = decodeFunctionData({ abi: erc20Abi, data: d.data });
    if (call.functionName === 'transfer') return { kind: 'transfer', to: call.args[0], raw: call.args[1] };
    if (call.functionName === 'approve') return { kind: 'approve', spender: call.args[0], raw: call.args[1] };
    if (call.functionName === 'transferFrom') return { kind: 'transferFrom', from: call.args[0], to: call.args[1], raw: call.args[2] };
  } catch {
    /* not an ERC-20 call */
  }
  return { kind: 'unknown', selector: d.data.slice(0, 10) };
}

async function tokenMeta(client: PublicClient, token: `0x${string}`) {
  try {
    const [symbol, decimals] = await Promise.all([
      client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
      client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    return { symbol, decimals };
  } catch {
    return null;
  }
}

async function isContract(client: PublicClient, address: `0x${string}`) {
  const code = await client.getCode({ address });
  return !!code && code !== '0x';
}

/** Reading that needs no network: used for the first paint and when the RPC is unreachable. */
export function offlineReading(d: Draft): Reading {
  const call = decodeCall(d);
  const eth = formatEther(BigInt(d.value));
  if (call.kind === 'native') {
    return { action: `Send ${eth} ETH`, counterparty: { label: 'To', address: d.to }, amount: `${eth} ETH`, checks: [], canSign: true };
  }
  if (call.kind === 'unknown') {
    return { action: 'Call a contract', counterparty: { label: 'Contract', address: d.to }, checks: [], canSign: true };
  }
  const who = call.kind === 'approve' ? call.spender : call.to;
  const verb = call.kind === 'approve' ? 'Allow spending of a token' : 'Send a token';
  return { action: verb, counterparty: { label: call.kind === 'approve' ? 'Spender' : 'To', address: who }, checks: [], canSign: true };
}

export async function analyze(d: Draft, signer?: `0x${string}`): Promise<Reading> {
  const reading = offlineReading(d);
  const checks: Check[] = [];
  const now = Math.floor(Date.now() / 1000);

  if (d.expiresAt && now > d.expiresAt) {
    checks.push({ state: 'warn', text: `This draft expired at ${new Date(d.expiresAt * 1000).toLocaleString()}. Ask your agent for a new one.` });
    reading.canSign = false;
  }
  if (signer && d.from && signer.toLowerCase() !== d.from.toLowerCase()) {
    checks.push({ state: 'warn', text: `The agent drafted this for ${d.from}, but you connected ${signer}.` });
  }

  const client = clientFor(d.chainId);
  if (!client) {
    return { ...reading, checks: [{ state: 'warn', text: `Cosign does not support chain ${d.chainId}. Do not sign this.` }], canSign: false };
  }

  try {
    const call = decodeCall(d);
    if (call.kind === 'native') {
      const contract = await isContract(client, d.to);
      checks.push(contract
        ? { state: 'warn', text: 'The recipient is a contract, not a wallet. ETH sent to a contract may not be recoverable.' }
        : { state: 'ok', text: 'The recipient is a wallet, not a contract.' });
    } else if (call.kind === 'unknown') {
      checks.push({ state: 'warn', text: `Cosign cannot read this call (function ${call.selector}). Sign only if you trust this contract and asked for this action.` });
      if (BigInt(d.value) > 0n) checks.push({ state: 'info', text: `It also attaches ${formatEther(BigInt(d.value))} ETH.` });
    } else {
      const meta = await tokenMeta(client, d.to);
      if (!meta) {
        checks.push({ state: 'warn', text: 'The contract does not answer like a token. Sign only if you expected this.' });
      }
      const units = meta ? `${formatUnits(call.raw, meta.decimals)} ${meta.symbol}` : `${call.raw.toString()} base units`;
      if (call.kind === 'approve') {
        const unlimited = call.raw === maxUint256;
        reading.action = unlimited ? `Allow unlimited ${meta?.symbol ?? 'token'} spending` : `Allow spending of ${units}`;
        reading.amount = unlimited ? 'Unlimited' : units;
        if (unlimited) checks.push({ state: 'warn', text: 'This is an unlimited approval. The spender can take every unit of this token you hold, now and later.' });
      } else {
        reading.action = `Send ${units}`;
        reading.amount = units;
        const contract = await isContract(client, call.to);
        checks.push(contract
          ? { state: 'warn', text: 'The recipient is a contract, not a wallet. Tokens sent to a contract may not be recoverable.' }
          : { state: 'ok', text: 'The recipient is a wallet, not a contract.' });
      }
      if (meta) checks.push({ state: 'ok', text: `Token: ${meta.symbol}, read from the contract at ${d.to}.` });
    }

    const from = signer ?? d.from;
    if (from) {
      try {
        await client.call({ account: from, to: d.to, data: d.data === '0x' ? undefined : d.data, value: BigInt(d.value) });
        const [gas, price] = await Promise.all([
          client.estimateGas({ account: from, to: d.to, data: d.data === '0x' ? undefined : d.data, value: BigInt(d.value) }),
          client.getGasPrice(),
        ]);
        checks.push({ state: 'ok', text: `It simulates cleanly from ${signer ? 'your wallet' : 'the expected signer'}. Network fee about ${Number(formatEther(gas * price)).toPrecision(2)} ETH.` });
      } catch (err: any) {
        checks.push({ state: 'warn', text: `It would fail if sent now: ${err?.shortMessage ?? 'the simulation reverted'}.` });
      }
    } else {
      checks.push({ state: 'pending', text: 'Connect your wallet to simulate it from your address.' });
    }
  } catch {
    checks.push({ state: 'warn', text: 'Cosign could not reach Robinhood Chain to check this draft. Read the raw details below before you sign.' });
  }

  return { ...reading, checks };
}

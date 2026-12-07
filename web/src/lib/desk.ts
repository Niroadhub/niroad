// The desk: signing rules and an opt-in history, stored only in this browser's localStorage.
// Holder access reads the $NIROAD balance of a connected wallet. The code is open, so access is
// a thank-you to holders, not a lock; the rules protect whoever sets them either way.
import { erc20Abi, formatUnits, getAddress, isAddress, maxUint256, parseEther, parseUnits } from 'viem';
import { token } from '../data/site';
import { clientFor, decodeCall, type Check, type Reading } from './analyze';
import type { Draft } from './draft';

export type Rules = { maxEth: string; blockTo: string[]; onlyTo: string[]; noUnlimited: boolean; keepHistory: boolean };
export type Entry = { key: string; at: number; action: string; to: string; chainId: number; status: 'opened' | 'signed' | 'reverted' | 'discarded'; tx?: string };
type Store = { rules: Rules; history: Entry[] };

const KEY = 'niroad.desk.v1';
// Rules saved before the rename from Cosign live under the old key; read them until the next save.
const OLD_KEY = 'cosign.desk.v1';
const MAX_HISTORY = 50;
export const emptyRules: Rules = { maxEth: '', blockTo: [], onlyTo: [], noUnlimited: false, keepHistory: false };

function load(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY) ?? '{}');
    return { rules: { ...emptyRules, ...raw.rules }, history: Array.isArray(raw.history) ? raw.history : [] };
  } catch {
    return { rules: { ...emptyRules }, history: [] };
  }
}
function save(s: Store) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export const getRules = () => load().rules;
export const getHistory = () => load().history;

export function setRules(rules: Rules) {
  const s = load();
  s.rules = rules;
  if (!rules.keepHistory) s.history = [];
  save(s);
}

export function clearHistory() {
  const s = load();
  s.history = [];
  save(s);
}

/** Splits a textarea of addresses; returns the bad lines so the form can name them. */
export function parseAddresses(text: string) {
  const parts = text.split(/[\s,]+/).map((p) => p.trim()).filter(Boolean);
  const bad = parts.filter((p) => !isAddress(p));
  return { list: parts.filter((p) => isAddress(p)).map((p) => getAddress(p)), bad };
}

export function validMaxEth(v: string) {
  if (!v.trim()) return true;
  try {
    parseEther(v.trim());
    return /^\d+(\.\d+)?$/.test(v.trim());
  } catch {
    return false;
  }
}

/** A short stable key for a draft payload, so the history updates one row per draft. */
export function draftKey(payload: string) {
  let h = 5381;
  for (let i = 0; i < payload.length; i++) h = ((h << 5) + h + payload.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function record(entry: Omit<Entry, 'at'> & { at?: number }) {
  const s = load();
  if (!s.rules.keepHistory) return;
  const i = s.history.findIndex((e) => e.key === entry.key);
  const row = { ...(i > -1 ? s.history[i] : {}), ...entry, at: entry.at ?? Date.now() } as Entry;
  if (i > -1) s.history.splice(i, 1);
  s.history.unshift(row);
  s.history = s.history.slice(0, MAX_HISTORY);
  save(s);
}

/** Checks a draft against the desk rules. Broken rules block signing on this browser. */
export function ruleChecks(d: Draft, reading: Reading): { checks: Check[]; block: boolean } {
  const r = getRules();
  const checks: Check[] = [];
  const counterparty = reading.counterparty.address.toLowerCase();
  if (r.maxEth && BigInt(d.value) > parseEther(r.maxEth)) {
    checks.push({ state: 'warn', text: `Your desk rule: no more than ${r.maxEth} ETH in one draft. This one attaches more.` });
  }
  if (r.blockTo.some((a) => a.toLowerCase() === counterparty)) {
    checks.push({ state: 'warn', text: `Your desk rule: never send to ${reading.counterparty.address}.` });
  }
  if (r.onlyTo.length && !r.onlyTo.some((a) => a.toLowerCase() === counterparty)) {
    checks.push({ state: 'warn', text: `Your desk rule: only send to addresses on your list. ${reading.counterparty.address} is not on it.` });
  }
  const call = decodeCall(d);
  const unlimited = (call.kind === 'approve' && call.raw === maxUint256) || (call.kind === 'permit2Approve' && call.raw === (1n << 160n) - 1n);
  if (r.noUnlimited && unlimited) {
    checks.push({ state: 'warn', text: 'Your desk rule: no unlimited approvals.' });
  }
  const block = checks.length > 0;
  if (block) checks.push({ state: 'info', text: 'Change the rule on your desk if you mean to sign this.' });
  else if (r.maxEth || r.blockTo.length || r.onlyTo.length || r.noUnlimited) checks.push({ state: 'ok', text: 'It keeps to the rules on your desk.' });
  return { checks, block };
}

export type Access =
  | { open: true; why: 'prelaunch' | 'no-minimum' | 'holder'; balance?: string }
  | { open: false; why: 'connect' | 'short' | 'unreachable'; balance?: string; min?: string };

export const holderMin = () => token.holderMin;

/** Desk access: open to everyone before launch, then to wallets holding at least token.holderMin. */
export async function access(address?: `0x${string}`): Promise<Access> {
  if (!token.contract) return { open: true, why: 'prelaunch' };
  if (!token.holderMin) return { open: true, why: 'no-minimum' };
  if (!address) return { open: false, why: 'connect', min: token.holderMin };
  try {
    const client = clientFor(4663)!;
    const contract = getAddress(token.contract);
    const [raw, decimals] = await Promise.all([
      client.readContract({ address: contract, abi: erc20Abi, functionName: 'balanceOf', args: [address] }),
      client.readContract({ address: contract, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    const balance = formatUnits(raw, decimals);
    return raw >= parseUnits(token.holderMin, decimals)
      ? { open: true, why: 'holder', balance }
      : { open: false, why: 'short', balance, min: token.holderMin };
  } catch {
    return { open: false, why: 'unreachable', min: token.holderMin };
  }
}

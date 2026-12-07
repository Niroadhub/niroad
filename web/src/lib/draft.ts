// Draft link format v1, decoded in the browser. Mirrors mcp/src/draft.js.
import { getAddress, isAddress, isHex } from 'viem';

export type Draft = {
  v: 1;
  chainId: number;
  to: `0x${string}`;
  value: string;
  data: `0x${string}`;
  from?: `0x${string}`;
  subject?: `0x${string}`;
  note?: string;
  agent?: string;
  createdAt: number;
  expiresAt: number;
};

function fromBase64Url(s: string) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function toBase64Url(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function encodeDraft(d: Draft) {
  return toBase64Url(JSON.stringify(d));
}

export function decodeDraft(payload: string): Draft {
  let d: any;
  try {
    d = JSON.parse(fromBase64Url(payload));
  } catch {
    throw new Error('The link is damaged or incomplete. Copy the whole link from your agent again.');
  }
  if (!d || d.v !== 1) throw new Error('This link was made by a newer or unknown version of Niroad.');
  if (!Number.isInteger(d.chainId)) throw new Error('The draft does not say which network it is for.');
  if (!isAddress(d.to)) throw new Error('The draft has no valid destination address.');
  if (!/^\d+$/.test(String(d.value))) throw new Error('The draft has an invalid amount.');
  if (!isHex(d.data)) throw new Error('The draft has invalid call data.');
  if (d.from !== undefined && !isAddress(d.from)) throw new Error('The draft names an invalid signer.');
  if (d.subject !== undefined && !isAddress(d.subject)) throw new Error('The draft names an invalid token.');
  return {
    v: 1,
    chainId: d.chainId,
    to: getAddress(d.to),
    value: String(d.value),
    data: d.data.toLowerCase(),
    from: d.from ? getAddress(d.from) : undefined,
    subject: d.subject ? getAddress(d.subject) : undefined,
    note: d.note ? String(d.note).slice(0, 280) : undefined,
    agent: d.agent ? String(d.agent).slice(0, 40) : undefined,
    createdAt: Number(d.createdAt) || 0,
    expiresAt: Number(d.expiresAt) || 0,
  };
}

/** Accepts a full Niroad link, a "#d=..." fragment, or the bare payload. */
export function payloadFrom(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const hash = s.includes('#') ? s.slice(s.indexOf('#') + 1) : s;
  const fromParams = new URLSearchParams(hash).get('d');
  if (fromParams) return fromParams;
  return /^[A-Za-z0-9_-]{20,}$/.test(hash) ? hash : null;
}

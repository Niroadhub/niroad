// Draft link format v1. The sign page (web/src/lib/draft.ts) decodes the same shape.
// The draft travels in the URL fragment, which browsers never send to a server.
import { getAddress, isAddress, isHex, parseEther } from 'viem';

export const DRAFT_VERSION = 1;
const MAX_NOTE = 280;
const MAX_AGENT = 40;

export function encodeDraft(draft) {
  const json = JSON.stringify(normalize(draft));
  return Buffer.from(json, 'utf8').toString('base64url');
}

export function decodeDraft(payload) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('This is not a Niroad draft: the payload is not valid base64url JSON.');
  }
  return normalize(parsed);
}

export function draftLink(signUrl, draft) {
  return `${signUrl}#d=${encodeDraft(draft)}`;
}

export function payloadFromLink(link) {
  const hash = String(link).split('#')[1] || '';
  const params = new URLSearchParams(hash);
  const d = params.get('d');
  if (!d) throw new Error('The link has no draft. Niroad links end in #d=...');
  return d;
}

function normalize(d) {
  if (!d || typeof d !== 'object') throw new Error('Draft must be an object.');
  if (d.v !== DRAFT_VERSION) throw new Error(`Unsupported draft version: ${d.v}`);
  if (!Number.isInteger(d.chainId)) throw new Error('Draft is missing chainId.');
  if (!isAddress(d.to)) throw new Error('Draft "to" is not an address.');
  if (!/^\d+$/.test(String(d.value))) throw new Error('Draft "value" must be a whole number of wei.');
  if (!isHex(d.data)) throw new Error('Draft "data" must be hex.');
  if (d.from !== undefined && !isAddress(d.from)) throw new Error('Draft "from" is not an address.');
  if (d.subject !== undefined && !isAddress(d.subject)) throw new Error('Draft "subject" is not an address.');
  const out = {
    v: DRAFT_VERSION,
    chainId: d.chainId,
    to: getAddress(d.to),
    value: String(d.value),
    data: d.data.toLowerCase(),
    createdAt: Number(d.createdAt),
  };
  if (d.from) out.from = getAddress(d.from);
  // The token a call is about, when the call data alone does not name it (a Pons curve buy). The sign page verifies it on chain.
  if (d.subject) out.subject = getAddress(d.subject);
  if (d.note) out.note = String(d.note).slice(0, MAX_NOTE);
  if (d.agent) out.agent = String(d.agent).slice(0, MAX_AGENT);
  return out;
}

/** Throws a plain-language error when a draft breaks the user's policy. */
export function checkPolicy(policy, { valueWei, counterparty }) {
  const names = policy.names ?? { maxEth: 'NIROAD_MAX_ETH', allowTo: 'NIROAD_ALLOW_TO' };
  if (policy.maxEth && valueWei > parseEther(policy.maxEth)) {
    throw new Error(`Refused: this sends more ETH than ${names.maxEth} (${policy.maxEth} ETH).`);
  }
  if (policy.allowTo.length && !policy.allowTo.includes(counterparty.toLowerCase())) {
    throw new Error(`Refused: ${counterparty} is not in ${names.allowTo}.`);
  }
}

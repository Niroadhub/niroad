import { gsap } from 'gsap';
import { createWalletClient, custom, formatEther, parseEther } from 'viem';
import { decodeDraft, encodeDraft, payloadFrom, type Draft } from './draft';
import { analyze, chainFor, clientFor, networkFor, offlineReading, type Check, type Reading } from './analyze';
import { prefersReducedMotion } from '../engine';
import { draftKey, record, ruleChecks } from './desk';
import { connectWallet, ensureChain, onWallet, walletProvider, walletState } from './wallet';

type View = 'empty' | 'error' | 'draft';

export function mountSignPage() {
  const root = document.querySelector<HTMLElement>('[data-view="draft"]');
  if (!root) return;

  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
  const field = (name: string) => $(`[data-f="${name}"]`);
  const views = (['empty', 'error', 'draft'] as View[]).map((v) => [v, $(`[data-view="${v}"]`)] as const);
  const form = $<HTMLFormElement>('[data-paste-form]');
  const input = $<HTMLInputElement>('#draft-link');
  const pasteError = $('[data-paste-error]');
  const checksEl = $('[data-checks]');
  const status = $('[data-status]');
  const signerEl = $('[data-signer]');
  const btnConnect = $<HTMLButtonElement>('[data-connect]');
  const btnSign = $<HTMLButtonElement>('[data-sign]');
  const btnDiscard = $<HTMLButtonElement>('[data-discard]');
  const stamp = $('[data-stamp]');
  const sig = $('#draft-sig');
  const noWallet = $('[data-nowallet]');

  let draft: Draft | null = null;
  let key = '';
  let reading: Reading | null = null;
  let account: `0x${string}` | null = null;
  let closed = false;
  const off: (() => void)[] = [];
  const on = (el: EventTarget, ev: string, fn: EventListener) => { el.addEventListener(ev, fn); off.push(() => el.removeEventListener(ev, fn)); };

  function show(view: View) {
    views.forEach(([name, el]) => { el.hidden = name !== view; });
  }

  function say(text: string, tone: 'info' | 'warn' = 'info', html = false) {
    if (html) status.innerHTML = text; else status.textContent = text;
    status.dataset.tone = tone;
  }

  function renderChecks(checks: Check[]) {
    checksEl.replaceChildren(...checks.map((c) => {
      const li = document.createElement('li');
      li.dataset.state = c.state;
      li.textContent = c.text;
      return li;
    }));
  }

  function renderReading(r: Reading) {
    if (draft) {
      const desk = ruleChecks(draft, r);
      r = { ...r, checks: [...r.checks, ...desk.checks], canSign: r.canSign && !desk.block };
    }
    reading = r;
    field('action').textContent = r.action;
    field('counterparty-label').textContent = r.counterparty.label;
    field('counterparty').textContent = r.counterparty.address;
    field('amount').textContent = r.amount ?? (draft && BigInt(draft.value) > 0n ? `${formatEther(BigInt(draft.value))} ETH` : 'None');
    if (r.checks.length) renderChecks(r.checks);
    syncButtons();
  }

  function syncButtons() {
    const ok = !!reading?.canSign && !closed;
    btnConnect.hidden = !!account;
    btnSign.hidden = !account;
    btnSign.disabled = !ok;
    btnConnect.disabled = closed;
    btnDiscard.disabled = closed;
    if (account || closed) noWallet.hidden = true;
  }

  function fail(message: string) {
    $('[data-error-text]').textContent = message;
    show('error');
  }

  async function open(payload: string) {
    try {
      draft = decodeDraft(payload);
      key = draftKey(payload);
    } catch (err) {
      return fail((err as Error).message);
    }
    const net = networkFor(draft.chainId);
    if (!net) return fail(`This draft is for chain ${draft.chainId}. Niroad only signs on Robinhood Chain (4663) and its testnet (46630).`);

    closed = false;
    account = null;
    stamp.hidden = true;
    stamp.classList.remove('stamp--void');
    stamp.textContent = 'Countersigned';
    gsap.set(sig.querySelectorAll('path'), { strokeDasharray: 1, strokeDashoffset: 1 });
    signerEl.textContent = 'Not connected';
    noWallet.hidden = true;
    say('');

    field('network').textContent = `${net.name} (${net.id})`;
    field('raw-to').textContent = draft.to;
    field('raw-value').textContent = draft.value;
    field('raw-data').textContent = draft.data;
    field('raw-chain').textContent = String(draft.chainId);
    const noteRow = field('note-row');
    noteRow.hidden = !draft.note;
    field('note').textContent = draft.note ?? '';
    $('[data-expiry]').textContent = draft.expiresAt ? `Expires ${new Date(draft.expiresAt * 1000).toLocaleString()}` : '';
    renderChecks([{ state: 'pending', text: 'Reading Robinhood Chain…' }]);
    renderReading(offlineReading(draft));
    show('draft');
    renderReading(await analyze(draft));
    const connected = walletState().address;
    if (connected) await useAccount(connected);
    if (reading) record({ key, action: reading.action, to: draft.to, chainId: draft.chainId, status: 'opened' });
  }

  function route() {
    const payload = payloadFrom(location.hash);
    if (payload) return void open(payload);
    // A plain in-page anchor such as #draft-link must not close a draft that is open.
    if (location.hash.length > 1 && !location.hash.includes('d=')) {
      document.getElementById(location.hash.slice(1))?.focus({ preventScroll: true });
      return;
    }
    show('empty');
  }

  function setHash(payload: string) {
    history.replaceState(history.state, '', `${location.pathname}#d=${payload}`);
    route();
  }

  function walletError(err: any, fallback: string) {
    if (err?.code === 4001 || /rejected|denied/i.test(err?.shortMessage ?? err?.message ?? '')) {
      return 'You declined in your wallet. Nothing was sent.';
    }
    return err?.shortMessage ?? err?.message ?? fallback;
  }

  function inkSignature() {
    const paths = sig.querySelectorAll('path');
    sig.removeAttribute('data-empty');
    if (prefersReducedMotion()) return gsap.set(paths, { strokeDashoffset: 0 });
    gsap.timeline()
      .to(paths[0], { strokeDashoffset: 0, duration: 1.1, ease: 'power2.inOut' })
      .to(paths[1], { strokeDashoffset: 0, duration: 0.35, ease: 'power2.out' });
  }

  function placeStamp(text: string, isVoid: boolean) {
    stamp.textContent = text;
    stamp.classList.toggle('stamp--void', isVoid);
    stamp.hidden = false;
    if (!prefersReducedMotion()) gsap.fromTo(stamp, { scale: 1.6, autoAlpha: 0, rotate: -2 }, { scale: 1, autoAlpha: 1, rotate: -7, duration: 0.35, ease: 'expo.out' });
  }

  on(form, 'submit', (e) => {
    e.preventDefault();
    const payload = payloadFrom(input.value);
    if (!payload) {
      input.setAttribute('aria-invalid', 'true');
      pasteError.textContent = 'That is not a Niroad link. It should end in #d= followed by a long code.';
      return;
    }
    input.removeAttribute('aria-invalid');
    pasteError.textContent = '';
    setHash(payload);
  });

  on($('[data-example]'), 'click', () => {
    const now = Math.floor(Date.now() / 1000);
    setHash(encodeDraft({
      v: 1,
      chainId: 46630,
      to: '0x000000000000000000000000000000000000dEaD',
      value: parseEther('0.0001').toString(),
      data: '0x',
      note: 'A testnet example. Signing it burns 0.0001 testnet ETH, which has no value.',
      agent: 'Niroad example',
      createdAt: now,
      expiresAt: now + 3600,
    }));
  });

  on($('[data-reset]'), 'click', () => {
    history.replaceState(history.state, '', location.pathname);
    input.value = '';
    show('empty');
    input.focus();
  });

  // Reads the draft again from the signer's address: the simulation and the agent's intended sender both need it.
  async function useAccount(addr: `0x${string}`) {
    if (!draft || closed) return;
    const d = draft;
    account = addr;
    signerEl.textContent = `Signing as ${addr}`;
    say('Connected. Checking the draft from your address…');
    renderChecks([{ state: 'pending', text: 'Simulating from your wallet…' }]);
    renderReading(await analyze(d, addr));
    if (draft !== d) return;
    say(reading?.canSign ? 'Read the checks above, then sign in your wallet.' : 'This draft cannot be signed.', reading?.canSign ? 'info' : 'warn');
    syncButtons();
  }

  // Phones open agent links in a plain browser; wallet apps only inject inside their own browser.
  function showNoWallet() {
    const url = location.href;
    const links: Record<string, string> = {
      metamask: `https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, '')}`,
      coinbase: `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}`,
    };
    noWallet.querySelectorAll<HTMLAnchorElement>('[data-open]').forEach((a) => { a.href = links[a.dataset.open!]; });
    noWallet.hidden = false;
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      return true;
    } catch {
      return false;
    }
  }

  noWallet.querySelectorAll<HTMLAnchorElement>('[data-open]').forEach((a) => on(a, 'click', () => { copyLink(); }));
  on($('[data-copy-link]'), 'click', async () => {
    say(await copyLink() ? 'Link copied. Paste it into your wallet app’s browser.' : 'Copy the address bar to open this draft in your wallet app.', 'info');
  });

  on(btnConnect, 'click', async () => {
    if (!draft) return;
    try {
      btnConnect.disabled = true;
      say('Waiting for your wallet…');
      const r = await connectWallet();
      if (r === 'none') {
        say('No wallet found in this browser.', 'warn');
        showNoWallet();
        return;
      }
      if (r === 'choose') {
        document.querySelector<HTMLButtonElement>('[data-wallet-btn]')?.click();
        say('Pick your wallet in the panel at the top of the page.');
        return;
      }
      await ensureChain(draft.chainId);
      if (account !== walletState().address) await useAccount(walletState().address!);
      else say(reading?.canSign ? 'Read the checks above, then sign in your wallet.' : 'This draft cannot be signed.', reading?.canSign ? 'info' : 'warn');
    } catch (err) {
      say(walletError(err, 'The wallet did not connect.'), 'warn');
    } finally {
      syncButtons();
    }
  });

  // The header's wallet button and this page share one connection.
  off.push(onWallet((w) => {
    if (!draft || closed) return;
    if (w.address && w.address !== account) useAccount(w.address);
    else if (!w.address && account) {
      account = null;
      signerEl.textContent = 'Not connected';
      say('');
      syncButtons();
    }
  }));

  on(btnSign, 'click', async () => {
    const provider = walletProvider();
    if (!draft || !account || !provider) return;
    const chain = chainFor(draft.chainId)!;
    const net = networkFor(draft.chainId)!;
    try {
      btnSign.disabled = true;
      await ensureChain(draft.chainId);
      say('Approve the transaction in your wallet…');
      const wallet = createWalletClient({ account, chain, transport: custom(provider) });
      const hash = await wallet.sendTransaction({
        account,
        chain,
        to: draft.to,
        value: BigInt(draft.value),
        data: draft.data === '0x' ? undefined : draft.data,
      });
      closed = true;
      syncButtons();
      inkSignature();
      const link = `<a class="inline" href="${net.explorer}/tx/${hash}" target="_blank" rel="noopener">${hash}</a>`;
      say(`Sent. Waiting for Robinhood Chain to confirm ${link}`, 'info', true);
      const receipt = await clientFor(draft.chainId)!.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (receipt.status === 'success') {
        placeStamp('Countersigned', false);
        record({ key, action: reading?.action ?? 'Transaction', to: draft.to, chainId: draft.chainId, status: 'signed', tx: hash });
        say(`Confirmed in block ${receipt.blockNumber}. ${link}`, 'info', true);
      } else {
        placeStamp('Void', true);
        record({ key, action: reading?.action ?? 'Transaction', to: draft.to, chainId: draft.chainId, status: 'reverted', tx: hash });
        say(`The transaction was included but reverted. Your network fee was spent. ${link}`, 'warn', true);
      }
    } catch (err) {
      if (!closed) syncButtons();
      say(walletError(err, 'The transaction could not be sent.'), 'warn');
    }
  });

  on(btnDiscard, 'click', () => {
    closed = true;
    syncButtons();
    placeStamp('Void', true);
    if (draft) record({ key, action: reading?.action ?? 'Transaction', to: draft.to, chainId: draft.chainId, status: 'discarded' });
    history.replaceState(history.state, '', location.pathname);
    say('Draft discarded. Nothing was sent, and the link is gone from this tab.');
  });

  // The footer's "Sign here." points here; keep the draft in the URL and go to whatever the reader should do next.
  const toNextStep = (e: Event) => {
    const a = (e.target as Element).closest?.('a[href="#draft-link"]');
    if (!a) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const draftOpen = !root.hidden;
    const target = draftOpen
      ? root.querySelector<HTMLElement>('.signactions button:not([hidden]):not([disabled])')
      : document.getElementById('draft-link');
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target?.focus({ preventScroll: true });
  };
  // Capture phase, so this runs before the router turns the click into a hash navigation.
  document.addEventListener('click', toNextStep, true);
  off.push(() => document.removeEventListener('click', toNextStep, true));
  on(window, 'hashchange', route);
  route();
  return () => off.forEach((f) => f());
}

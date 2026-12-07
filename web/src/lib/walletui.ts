import { networkFor } from './analyze';
import { balances, connectWallet, disconnectWallet, ensureChain, HOME_CHAIN, onWallet, startWallet, walletState, wallets } from './wallet';

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function errText(err: any, fallback: string) {
  if (err?.code === 4001 || /rejected|denied/i.test(err?.message ?? '')) return 'You declined in your wallet.';
  return fallback;
}

/** The header's wallet button and its panel. Re-mounted on every page, while the connection itself lives on. */
export function mountWallet() {
  const root = document.querySelector<HTMLElement>('[data-wallet]');
  if (!root) return;
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const btn = $<HTMLButtonElement>('[data-wallet-btn]');
  const panel = $('[data-wallet-panel]');
  const label = $('[data-wallet-label]');
  const status = $('[data-wallet-status]');
  const parts = { choose: $('[data-wallet-choose]'), none: $('[data-wallet-none]'), on: $('[data-wallet-on]') };
  const off: (() => void)[] = [];
  const on = (el: EventTarget, ev: string, fn: EventListener) => { el.addEventListener(ev, fn); off.push(() => el.removeEventListener(ev, fn)); };
  const defaultLabel = label.innerHTML;
  let shownFor = '';

  const showPart = (name: keyof typeof parts | null) => Object.entries(parts).forEach(([k, el]) => { el.hidden = k !== name; });
  const say = (t: string) => { status.textContent = t; };

  function open() {
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  }
  function close(focus = false) {
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    say('');
    if (focus) btn.focus();
  }

  function render() {
    const s = walletState();
    if (!s.address) {
      btn.dataset.state = 'off';
      label.innerHTML = defaultLabel;
      btn.removeAttribute('aria-label');
      if (!panel.hidden && parts.on.hidden === false) close();
      return;
    }
    const wrong = s.chainId !== HOME_CHAIN && s.chainId !== 46630;
    btn.dataset.state = wrong ? 'wrong' : 'on';
    label.textContent = wrong ? 'Wrong network' : shortAddr(s.address);
    btn.setAttribute('aria-label', wrong ? 'Wallet on the wrong network' : `Wallet ${s.address}`);
    $('[data-wallet-name]').textContent = s.name ?? 'Connected';
    $('[data-wallet-addr]').textContent = s.address;
    const net = s.chainId ? networkFor(s.chainId) : null;
    const netEl = $('[data-wallet-net]');
    netEl.textContent = net ? net.name : `Chain ${s.chainId}, not Robinhood Chain`;
    netEl.dataset.state = wrong ? 'wrong' : 'ok';
    $('[data-wallet-switch]').hidden = !wrong;
    $<HTMLAnchorElement>('[data-wallet-explorer]').href = `${networkFor(HOME_CHAIN)!.explorer}/address/${s.address}`;
    if (!panel.hidden) showPart('on');
    if (shownFor !== s.address && !panel.hidden) loadBalances(s.address);
  }

  async function loadBalances(address: `0x${string}`) {
    shownFor = address;
    const eth = $('[data-wallet-eth]');
    const tok = $('[data-wallet-token]');
    eth.textContent = '…';
    try {
      const b = await balances(address);
      if (walletState().address !== address) return;
      eth.textContent = b.eth;
      if (b.token) tok.textContent = b.token;
    } catch {
      eth.textContent = 'Could not read';
    }
  }

  function listWallets() {
    const list = $('[data-wallet-list]');
    list.replaceChildren(...wallets().map((w) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      if (w.icon) {
        const img = document.createElement('img');
        img.src = w.icon;
        img.alt = '';
        b.append(img);
      }
      b.append(w.name);
      b.addEventListener('click', () => connect(w.rdns));
      li.append(b);
      return li;
    }));
  }

  async function connect(rdns?: string) {
    try {
      say(rdns || wallets().length === 1 ? 'Waiting for your wallet…' : '');
      const r = await connectWallet(rdns);
      if (r === 'none') { showPart('none'); return say(''); }
      if (r === 'choose') { listWallets(); showPart('choose'); return; }
      showPart('on');
      say('');
      if (walletState().chainId !== HOME_CHAIN) {
        say('Asking your wallet to switch to Robinhood Chain…');
        try { await ensureChain(HOME_CHAIN); say(''); } catch (err) { say(errText(err, 'Your wallet stayed on its current network.')); }
      }
      shownFor = '';
      render();
      loadBalances(walletState().address!);
    } catch (err) {
      say(errText(err, 'The wallet did not connect.'));
    }
  }

  on(btn, 'click', async () => {
    if (!panel.hidden) return close();
    open();
    await startWallet();
    if (walletState().address) {
      showPart('on');
      say('');
      shownFor = '';
      render();
      loadBalances(walletState().address!);
    } else {
      showPart(null);
      connect();
    }
  });
  on($('[data-wallet-switch]'), 'click', async () => {
    try { say('Asking your wallet to switch…'); await ensureChain(HOME_CHAIN); say(''); } catch (err) { say(errText(err, 'The wallet did not switch.')); }
  });
  on($('[data-wallet-copy]'), 'click', async () => {
    const a = walletState().address;
    if (!a) return;
    try { await navigator.clipboard.writeText(a); say('Address copied.'); } catch { say('Copy did not work in this browser.'); }
  });
  on($('[data-wallet-off]'), 'click', async () => {
    await disconnectWallet();
    close(true);
  });
  on(document, 'keydown', ((e: KeyboardEvent) => { if (e.key === 'Escape' && !panel.hidden) close(true); }) as EventListener);
  on(document, 'pointerdown', ((e: PointerEvent) => { if (!panel.hidden && !root.contains(e.target as Node)) close(); }) as EventListener);

  off.push(onWallet(render));
  startWallet();
  return () => off.forEach((f) => f());
}

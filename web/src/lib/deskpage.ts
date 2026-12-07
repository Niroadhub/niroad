import { connectWallet, onWallet, walletState } from './wallet';
import { networks } from '../data/site';
import { access, clearHistory, emptyRules, getHistory, getRules, parseAddresses, setRules, validMaxEth, type Access } from './desk';

const STATUS: Record<string, string> = { opened: 'Opened', signed: 'Signed', reverted: 'Reverted', discarded: 'Discarded' };

export function mountDesk() {
  const root = document.querySelector<HTMLElement>('[data-desk]');
  if (!root) return;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const form = $<HTMLFormElement>('[data-rules]');
  const set = $<HTMLFieldSetElement>('[data-rules-set]');
  const field = <T extends HTMLElement>(name: string) => form.elements.namedItem(name) as unknown as T;
  const error = $('[data-rules-error]');
  const status = $('[data-rules-status]');
  const list = $<HTMLOListElement>('[data-history]');
  const off: (() => void)[] = [];
  const on = (el: EventTarget, ev: string, fn: EventListener) => { el.addEventListener(ev, fn); off.push(() => el.removeEventListener(ev, fn)); };

  function fill() {
    const r = getRules();
    field<HTMLInputElement>('maxEth').value = r.maxEth;
    field<HTMLTextAreaElement>('blockTo').value = r.blockTo.join('\n');
    field<HTMLTextAreaElement>('onlyTo').value = r.onlyTo.join('\n');
    field<HTMLInputElement>('noUnlimited').checked = r.noUnlimited;
    field<HTMLInputElement>('keepHistory').checked = r.keepHistory;
  }

  function renderHistory() {
    const rows = getHistory();
    const keeping = getRules().keepHistory;
    $('[data-history-meta]').textContent = keeping ? `${rows.length} of the last 50 drafts` : 'Off';
    $('[data-history-empty]').hidden = rows.length > 0;
    $('[data-history-empty]').textContent = keeping
      ? 'Nothing yet. Open a draft on the sign page and it shows up here.'
      : 'Nothing yet. Turn on history above, then open a draft on the sign page.';
    list.hidden = rows.length === 0;
    $('[data-history-actions]').hidden = rows.length === 0;
    list.replaceChildren(...rows.map((e) => {
      const li = document.createElement('li');
      const time = document.createElement('time');
      time.dateTime = new Date(e.at).toISOString();
      time.textContent = new Date(e.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      const action = document.createElement('span');
      action.className = 'history__action';
      action.textContent = e.action;
      const st = document.createElement('span');
      st.className = 'history__status';
      st.dataset.s = e.status;
      st.textContent = STATUS[e.status] ?? e.status;
      li.append(time, action, st);
      const net = (networks as Record<number, { explorer: string }>)[e.chainId];
      if (e.tx && net) {
        const a = document.createElement('a');
        a.className = 'inline mono history__tx';
        a.href = `${net.explorer}/tx/${e.tx}`;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = `${e.tx.slice(0, 10)}…${e.tx.slice(-6)}`;
        li.append(a);
      }
      return li;
    }));
  }

  function showAccess(a: Access) {
    const text = $('[data-access-text]');
    const actions = $('[data-access-actions]');
    set.disabled = !a.open;
    if (a.open) {
      actions.hidden = true;
      text.textContent = a.why === 'prelaunch'
        ? 'Open to everyone until $NIROAD launches.'
        : a.why === 'no-minimum'
          ? 'Open to everyone. No minimum holding is set.'
          : `Open. This wallet holds ${a.balance} $NIROAD.`;
      return;
    }
    actions.hidden = false;
    text.textContent = a.why === 'connect'
      ? `The desk opens for wallets holding at least ${a.min} $NIROAD. Connect to check. Nothing is signed or sent.`
      : a.why === 'short'
        ? `This wallet holds ${a.balance} $NIROAD. The desk opens at ${a.min}.`
        : 'Niroad could not reach Robinhood Chain to read your balance. Try again in a moment.';
  }

  on(form, 'submit', (e) => {
    e.preventDefault();
    const maxEth = field<HTMLInputElement>('maxEth');
    const block = parseAddresses(field<HTMLTextAreaElement>('blockTo').value);
    const only = parseAddresses(field<HTMLTextAreaElement>('onlyTo').value);
    const problems: string[] = [];
    maxEth.toggleAttribute('aria-invalid', !validMaxEth(maxEth.value));
    if (!validMaxEth(maxEth.value)) problems.push('Most ETH must be a number such as 0.1, or empty.');
    field<HTMLTextAreaElement>('blockTo').toggleAttribute('aria-invalid', block.bad.length > 0);
    field<HTMLTextAreaElement>('onlyTo').toggleAttribute('aria-invalid', only.bad.length > 0);
    [...block.bad, ...only.bad].forEach((b) => problems.push(`"${b.slice(0, 20)}" is not an address.`));
    error.textContent = problems.join(' ');
    status.textContent = '';
    if (problems.length) return;
    setRules({
      maxEth: maxEth.value.trim(),
      blockTo: block.list,
      onlyTo: only.list,
      noUnlimited: field<HTMLInputElement>('noUnlimited').checked,
      keepHistory: field<HTMLInputElement>('keepHistory').checked,
    });
    fill();
    renderHistory();
    status.textContent = 'Saved. The sign page applies these rules to the next draft you open in this browser.';
  });

  on($('[data-rules-clear]'), 'click', () => {
    setRules({ ...emptyRules });
    fill();
    renderHistory();
    error.textContent = '';
    status.textContent = 'Rules cleared. History is off.';
  });

  on($('[data-history-clear]'), 'click', () => {
    clearHistory();
    renderHistory();
    status.textContent = '';
  });

  on($('[data-access-connect]'), 'click', async () => {
    try {
      const r = await connectWallet();
      if (r === 'none') {
        $('[data-access-text]').textContent = 'No wallet found in this browser. Open the desk in a browser with a wallet extension.';
        return;
      }
      if (r === 'choose') {
        document.querySelector<HTMLButtonElement>('[data-wallet-btn]')?.click();
        $('[data-access-text]').textContent = 'Pick your wallet in the panel at the top of the page.';
      }
    } catch {
      $('[data-access-text]').textContent = 'The wallet did not connect.';
    }
  });

  // Uses the wallet connected in the header, and checks again when it changes.
  let checked = '';
  off.push(onWallet(async (w) => {
    if (!w.address || w.address === checked) return;
    checked = w.address;
    $('[data-access-text]').textContent = 'Reading your balance…';
    showAccess(await access(w.address));
  }));

  fill();
  renderHistory();
  if (!walletState().address) access().then(showAccess);
  return () => off.forEach((f) => f());
}

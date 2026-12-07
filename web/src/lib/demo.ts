// The home page demo: a scripted agent, a draft sheet and a signature pad. It runs only in the
// browser, touches no wallet and no RPC, and says so on screen.
import { gsap } from 'gsap';
import { encodeDraft } from './draft';
import { prefersReducedMotion } from '../engine';
import { UNISWAP } from './known';

const MAX_ETH = 0.1;
const TOKENS = ['ETH', 'USDG', 'TSLA', 'NVDA', 'AAPL', 'AMZN', 'MSFT', 'META', 'PLTR', 'SPY'];
const ROUTER = '0x4f1c2e9a7b3d58c06e2a91f7d3b5c8e0a6d2f913';

type Check = { state: 'ok' | 'warn'; text: string };
type Plan =
  | { kind: 'reply'; text: string }
  | {
      kind: 'draft';
      action: string;
      toLabel: string;
      to: string;
      amount: string;
      note: string;
      checks: Check[];
      reply: string;
      risky: boolean;
    };

// Deterministic placeholder address for a name, so "my sister" always maps to the same demo wallet.
function demoAddress(seed: string) {
  let h = 2166136261;
  let out = '';
  for (let i = 0; out.length < 40; i++) {
    h ^= seed.charCodeAt(i % seed.length) + i;
    h = Math.imul(h, 16777619) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return `0x${out.slice(0, 40)}`;
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function plan(input: string): Plan {
  const text = input.trim();
  const low = text.toLowerCase();
  if (!text) return { kind: 'reply', text: 'Tell me what to draft. For example: send 10 USDG to 0x7a0c4be1…' };

  const symbol = TOKENS.find((t) => new RegExp(`\\b${t}\\b`, 'i').test(text)) ?? null;
  const num = low.match(/(\d+(?:[.,]\d+)?)/)?.[1]?.replace(',', '.') ?? null;

  if (/\b(sell|bridge|stake)\b/.test(low)) {
    return { kind: 'reply', text: 'Selling, bridging and staking are not built yet. Cosign drafts transfers, approvals, Uniswap swaps and Pons buys.' };
  }
  if (/\bpons\b/.test(low) || (/\bbuy\b/.test(low) && !/\bswap\b/.test(low))) {
    return { kind: 'reply', text: 'A Pons buy needs the launch token address and your wallet address, so this demo leaves it out. The real tool is cosign_draft_pons_buy.' };
  }
  if (/\b(swap|trade|exchange)\b/.test(low)) {
    const pair = [...text.matchAll(/\b(ETH|USDG|TSLA|NVDA|AAPL|AMZN|MSFT|META|PLTR|SPY)\b/gi)].map((m) => m[1].toUpperCase());
    const [from, to] = pair.length >= 2 ? pair : ['ETH', pair[0] ?? 'NVDA'];
    if (!num) return { kind: 'reply', text: `How much ${from}? For example: swap 0.05 ETH for NVDA.` };
    if (from === to) return { kind: 'reply', text: 'Those are the same token. Name two different ones.' };
    if (from === 'ETH' && Number(num) > MAX_ETH) {
      return { kind: 'reply', text: `Refused: ${num} ETH is above COSIGN_MAX_ETH (${MAX_ETH}). Nothing was drafted.` };
    }
    return {
      kind: 'draft',
      action: `Swap ${num} ${from} for ${to}`,
      toLabel: 'Router',
      to: `${short(UNISWAP.router)} (Uniswap v3)`,
      amount: `${num} ${from}`,
      note: `The real tool quotes Uniswap and sets the least ${to} you accept. This demo has no price feed, so it shows no price.`,
      checks: [
        { state: 'ok', text: 'The router is the Uniswap v3 address listed for Robinhood Chain.' },
        { state: 'ok', text: `The ${to} goes to the wallet that signs.` },
      ],
      reply: `Drafted a swap of ${num} ${from} for ${to}. Nothing has been sent.`,
      risky: false,
    };
  }
  const addr = text.match(/0x[0-9a-fA-F]{40}/)?.[0] ?? null;
  const name = text.match(/\bto (?:my )?([a-z][a-z' -]{1,24}?)(?:'s)?(?: wallet)?(?:[.,!]|$)/i)?.[1]?.trim() ?? null;

  if (/\b(approve|approval|allow|allowance)\b/.test(low)) {
    const tok = symbol && symbol !== 'ETH' ? symbol : 'USDG';
    const unlimited = /\b(unlimited|infinite|max|everything|all)\b/.test(low) || !num;
    const spender = addr ?? ROUTER;
    return {
      kind: 'draft',
      action: unlimited ? `Approve unlimited ${tok}` : `Approve ${num} ${tok}`,
      toLabel: 'Spender',
      to: short(spender),
      amount: unlimited ? 'No limit' : `${num} ${tok}`,
      note: unlimited ? 'You asked for an unlimited approval.' : `An allowance of ${num} ${tok}, as you asked.`,
      checks: [
        { state: 'ok', text: 'The spender is a contract, as an approval expects.' },
        unlimited
          ? { state: 'warn', text: `Unlimited approval. This contract could move all of your ${tok}, now or later.` }
          : { state: 'ok', text: `The allowance is capped at ${num} ${tok}.` },
      ],
      reply: `Drafted an approval for ${short(spender)}. Nothing has been sent.`,
      risky: unlimited,
    };
  }

  if (/\b(send|pay|transfer|give|tip)\b/.test(low) || (num && symbol)) {
    if (!num) return { kind: 'reply', text: 'How much? For example: send 25 USDG to 0x7a0c4be1…' };
    const tok = symbol ?? 'ETH';
    const amount = Number(num);
    if (!(amount > 0)) return { kind: 'reply', text: 'The amount has to be more than zero.' };
    if (tok === 'ETH' && amount > MAX_ETH) {
      return {
        kind: 'reply',
        text: `Refused: ${num} ETH is above COSIGN_MAX_ETH (${MAX_ETH}). Nothing was drafted. Raise the limit in your config if you meant it.`,
      };
    }
    if (!addr && !name) return { kind: 'reply', text: `Who should receive ${num} ${tok}? Give me a 0x address.` };
    const to = addr ?? demoAddress(name!);
    const who = addr ? short(addr) : `${short(to)} (demo address for "${name}")`;
    return {
      kind: 'draft',
      action: `Send ${num} ${tok}`,
      toLabel: 'To',
      to: who,
      amount: `${num} ${tok}`,
      note: name ? `For ${name}, as you asked.` : 'As you asked.',
      checks: [
        { state: 'ok', text: 'The recipient is a wallet, not a contract.' },
        { state: 'ok', text: 'The transfer simulates cleanly from your address.' },
      ],
      reply: addr
        ? `Drafted a transfer of ${num} ${tok}. Nothing has been sent.`
        : `Drafted a transfer of ${num} ${tok}. "${name}" is not an address, so the demo made one up. A real agent needs the actual address.`,
      risky: false,
    };
  }

  return { kind: 'reply', text: 'I can draft a transfer, an approval or a swap. Try: swap 0.05 ETH for NVDA' };
}

export function mountDemo() {
  const root = document.querySelector<HTMLElement>('[data-demo]');
  if (!root) return;
  const reduced = prefersReducedMotion();
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const form = $<HTMLFormElement>('[data-demo-form]');
  const input = $<HTMLInputElement>('#demo-ask');
  const log = $('[data-demo-log]');
  const sheet = $('[data-demo-sheet]');
  const checks = $('[data-demo-checks]');
  const canvas = $<HTMLCanvasElement>('[data-pad]');
  const pad = $('[data-pad-wrap]');
  const hint = $('[data-pad-hint]');
  const stamp = $('[data-demo-stamp]');
  const autoSig = root.querySelector<SVGSVGElement>('[data-demo-autosig]')!;
  const btnSign = $<HTMLButtonElement>('[data-demo-sign]');
  const btnAuto = $<HTMLButtonElement>('[data-demo-auto]');
  const btnClear = $<HTMLButtonElement>('[data-demo-clear]');
  const btnVoid = $<HTMLButtonElement>('[data-demo-void]');
  const status = $('[data-demo-status]');
  const ctx = canvas.getContext('2d')!;
  const off: (() => void)[] = [];
  const on = (el: EventTarget, ev: string, fn: EventListener, opts?: AddEventListenerOptions) => {
    el.addEventListener(ev, fn, opts);
    off.push(() => el.removeEventListener(ev, fn, opts));
  };

  let strokes: { x: number; y: number }[][] = [];
  let inked = 0;
  let drawing = false;
  let state: 'empty' | 'draft' | 'done' = 'empty';
  let risky = false;
  let typing: gsap.core.Tween | null = null;

  const field = (n: string) => $(`[data-d="${n}"]`);

  function sizeCanvas() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  }

  function redraw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim() || '#2c44c9';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes) {
      if (s.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(s[0].x, s[0].y);
      for (let i = 1; i < s.length - 1; i++) {
        const mx = (s[i].x + s[i + 1].x) / 2;
        const my = (s[i].y + s[i + 1].y) / 2;
        ctx.quadraticCurveTo(s[i].x, s[i].y, mx, my);
      }
      ctx.lineTo(s[s.length - 1].x, s[s.length - 1].y);
      ctx.stroke();
    }
  }

  function syncButtons() {
    const open = state === 'draft';
    btnSign.disabled = !open || inked < 80;
    btnAuto.disabled = !open || inked > 0;
    btnClear.disabled = !open || inked === 0;
    btnVoid.disabled = !open;
    canvas.style.pointerEvents = open ? 'auto' : 'none';
    pad.dataset.ready = String(open);
    hint.textContent = state === 'empty'
      ? 'The signature line opens once there is a draft.'
      : state === 'draft'
        ? inked ? '' : 'Draw your signature on the line.'
        : '';
  }

  const point = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  on(canvas, 'pointerdown', (ev) => {
    const e = ev as PointerEvent;
    if (state !== 'draft') return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drawing = true;
    strokes.push([point(e)]);
  });
  on(canvas, 'pointermove', (ev) => {
    if (!drawing) return;
    const e = ev as PointerEvent;
    const s = strokes[strokes.length - 1];
    const p = point(e);
    const last = s[s.length - 1];
    inked += Math.hypot(p.x - last.x, p.y - last.y);
    s.push(p);
    redraw();
    if (inked > 0 && inked < 200) syncButtons();
  });
  const end = () => { drawing = false; syncButtons(); };
  on(canvas, 'pointerup', end);
  on(canvas, 'pointercancel', end);

  function say(who: 'you' | 'agent', text: string, link?: string) {
    const li = document.createElement('li');
    li.className = `demo__msg demo__msg--${who}`;
    const by = document.createElement('span');
    by.className = 'demo__by';
    by.textContent = who === 'you' ? 'You' : 'Agent';
    const body = document.createElement('p');
    li.append(by, body);
    if (link) {
      const l = document.createElement('code');
      l.className = 'demo__link';
      l.textContent = link;
      li.append(l);
    }
    log.append(li);
    log.scrollTop = log.scrollHeight;
    if (who === 'agent' && !reduced) {
      const o = { n: 0 };
      typing?.kill();
      typing = gsap.to(o, {
        n: text.length, duration: Math.min(1.1, text.length / 70), ease: 'none',
        onUpdate: () => { body.textContent = text.slice(0, Math.round(o.n)); },
      });
    } else body.textContent = text;
  }

  function stampDown(label: string, isVoid: boolean) {
    stamp.textContent = label;
    stamp.classList.toggle('stamp--void', isVoid);
    stamp.hidden = false;
    if (reduced) return;
    gsap.timeline()
      .fromTo(stamp, { autoAlpha: 0, scale: 2.6, rotate: 6 }, { autoAlpha: 1, scale: 1, rotate: -7, duration: 0.32, ease: 'power4.in' })
      .fromTo(sheet, { y: 0, rotate: 0 }, { y: 4, rotate: 0.35, duration: 0.07, yoyo: true, repeat: 3, ease: 'power1.inOut' })
      .fromTo(stamp, { '--ring': 0 }, { '--ring': 1, duration: 0.6, ease: 'power2.out' }, '<');
  }

  function reset(keepLog = false) {
    state = 'empty';
    strokes = [];
    inked = 0;
    risky = false;
    redraw();
    gsap.set(autoSig.querySelectorAll('path'), { strokeDashoffset: 1 });
    autoSig.style.visibility = 'hidden';
    stamp.hidden = true;
    sheet.dataset.state = 'empty';
    for (const n of ['action', 'to', 'amount', 'note']) field(n).textContent = '';
    field('to-label').textContent = 'To';
    $('[data-demo-meta]').textContent = 'Waiting for a request';
    checks.replaceChildren();
    status.textContent = '';
    if (!keepLog) log.replaceChildren();
    syncButtons();
  }

  function fill(p: Extract<Plan, { kind: 'draft' }>) {
    reset(true);
    state = 'draft';
    risky = p.risky;
    sheet.dataset.state = 'draft';
    field('action').textContent = p.action;
    field('to-label').textContent = p.toLabel;
    field('to').textContent = p.to;
    field('amount').textContent = p.amount;
    field('note').textContent = p.note;
    $('[data-demo-meta]').textContent = 'Demo draft. Expires in 30 minutes.';
    for (const c of p.checks) {
      const li = document.createElement('li');
      li.dataset.state = c.state;
      li.textContent = c.text;
      checks.append(li);
    }
    if (!reduced) {
      gsap.fromTo(sheet.querySelectorAll('[data-d], [data-demo-checks] li'),
        { clipPath: 'inset(0 100% 0 0)' },
        { clipPath: 'inset(0 0% 0 0)', duration: 0.5, stagger: 0.08, ease: 'power2.out', clearProps: 'clipPath' });
    }
    syncButtons();
  }

  function ask(text: string) {
    if (!text.trim()) { input.focus(); return; }
    say('you', text);
    const p = plan(text);
    if (p.kind === 'reply') {
      reset(true);
      say('agent', p.text);
      return;
    }
    const link = `cosign-rh.netlify.app/sign#d=${encodeDraft({
      v: 1, chainId: 4663, to: '0x0000000000000000000000000000000000000000', value: '0', data: '0x',
      note: p.note, createdAt: 0, expiresAt: 0,
    }).slice(0, 22)}…`;
    say('agent', p.reply, link);
    fill(p);
  }

  on(form, 'submit', (e) => {
    e.preventDefault();
    ask(input.value);
    input.value = '';
  });
  root.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach((b) => on(b, 'click', () => ask(b.dataset.ask!)));

  on(btnClear, 'click', () => { strokes = []; inked = 0; redraw(); syncButtons(); });

  on(btnAuto, 'click', () => {
    autoSig.style.visibility = 'visible';
    inked = 999;
    const paths = autoSig.querySelectorAll('path');
    if (reduced) gsap.set(paths, { strokeDashoffset: 0 });
    else gsap.timeline().to(paths[0], { strokeDashoffset: 0, duration: 0.9, ease: 'power1.inOut' }).to(paths[1], { strokeDashoffset: 0, duration: 0.25 });
    syncButtons();
    btnSign.focus();
  });

  on(btnSign, 'click', () => {
    state = 'done';
    sheet.dataset.state = 'done';
    syncButtons();
    stampDown('Countersigned', false);
    $<HTMLButtonElement>('[data-demo-reset]').focus({ preventScroll: true });
    status.textContent = risky
      ? 'You countersigned an unlimited approval. In the real app your wallet asks once more, and that is the one to read twice. Nothing was sent.'
      : 'Countersigned. In the real app this is where your wallet asks you to confirm. Nothing was sent.';
  });

  on(btnVoid, 'click', () => {
    state = 'done';
    sheet.dataset.state = 'done';
    syncButtons();
    stampDown('Void', true);
    $<HTMLButtonElement>('[data-demo-reset]').focus({ preventScroll: true });
    status.textContent = 'Discarded. The draft is void and nothing was sent.';
  });

  on($('[data-demo-reset]'), 'click', () => { reset(); input.focus(); });

  const ro = new ResizeObserver(sizeCanvas);
  ro.observe(canvas);
  off.push(() => ro.disconnect());
  gsap.set(autoSig.querySelectorAll('path'), { strokeDasharray: 1, strokeDashoffset: 1 });
  reset();
  return () => { typing?.kill(); off.forEach((f) => f()); };
}

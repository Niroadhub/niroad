// One wallet connection for the whole site. Niroad only learns the address and asks the wallet to
// sign drafts; the key never leaves the wallet.
import { erc20Abi, formatEther, formatUnits, getAddress, numberToHex, type EIP1193Provider } from 'viem';
import { clientFor, networkFor, rpcUrls } from './analyze';
import { site, token } from '../data/site';

export type WalletInfo = { uuid: string; name: string; icon: string; rdns: string };
type Found = { info: WalletInfo; provider: EIP1193Provider };
export type WalletState = { address: `0x${string}` | null; chainId: number | null; name: string | null };

export const HOME_CHAIN = 4663;
// Remembers which wallet was connected, so a reload reconnects without a prompt. Holds no address.
const KEY = 'niroad.wallet.v1';

const found = new Map<string, Found>();
const subs = new Set<(s: WalletState) => void>();
let current: Found | null = null;
let state: WalletState = { address: null, chainId: null, name: null };
let started: Promise<void> | null = null;
let detach: (() => void) | null = null;

const emit = () => subs.forEach((fn) => fn(state));
const set = (next: Partial<WalletState>) => { state = { ...state, ...next }; emit(); };

export const walletState = () => state;
export const walletProvider = () => current?.provider ?? null;
export const wallets = () => [...found.values()].map((f) => f.info);

export function onWallet(fn: (s: WalletState) => void) {
  subs.add(fn);
  fn(state);
  return () => { subs.delete(fn); };
}

function listen(f: Found) {
  detach?.();
  const p = f.provider as EIP1193Provider & { removeListener?: (e: string, fn: (...a: any[]) => void) => void };
  const onAccounts = (accs: string[]) => {
    if (!accs?.length) return void forget();
    set({ address: getAddress(accs[0]) });
  };
  const onChain = (id: string) => set({ chainId: Number(id) });
  p.on?.('accountsChanged', onAccounts as any);
  p.on?.('chainChanged', onChain as any);
  detach = () => {
    p.removeListener?.('accountsChanged', onAccounts);
    p.removeListener?.('chainChanged', onChain);
  };
}

function forget() {
  detach?.();
  detach = null;
  current = null;
  try { localStorage.removeItem(KEY); } catch {}
  set({ address: null, chainId: null, name: null });
}

async function adopt(f: Found, address: string) {
  current = f;
  listen(f);
  const chainId = Number(await f.provider.request({ method: 'eth_chainId' }));
  try { localStorage.setItem(KEY, f.info.rdns); } catch {}
  set({ address: getAddress(address), chainId, name: f.info.name });
}

/** Finds the wallets in this browser (EIP-6963, then the legacy window.ethereum) and quietly reconnects the last one. */
export function startWallet() {
  if (started) return started;
  started = (async () => {
    window.addEventListener('eip6963:announceProvider', ((e: CustomEvent<Found>) => {
      found.set(e.detail.info.rdns, e.detail);
    }) as EventListener);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    await new Promise((r) => setTimeout(r, 150));
    const legacy = (window as { ethereum?: EIP1193Provider }).ethereum;
    if (!found.size && legacy) found.set('injected', { info: { uuid: 'injected', name: 'Browser wallet', icon: '', rdns: 'injected' }, provider: legacy });

    let last: string | null = null;
    try { last = localStorage.getItem(KEY); } catch {}
    const f = last ? found.get(last) : null;
    if (!f) return;
    try {
      const [addr] = (await f.provider.request({ method: 'eth_accounts' })) as string[];
      if (addr) await adopt(f, addr);
    } catch {}
  })();
  return started;
}

/** Connects a wallet. With several in the browser and none named, returns 'choose' so the caller can ask. */
export async function connectWallet(rdns?: string): Promise<'connected' | 'choose' | 'none'> {
  await startWallet();
  if (state.address && current && (!rdns || current.info.rdns === rdns)) return 'connected';
  const list = [...found.values()];
  const f = rdns ? found.get(rdns) : list.length === 1 ? list[0] : null;
  if (!list.length) return 'none';
  if (!f) return 'choose';
  const [addr] = (await f.provider.request({ method: 'eth_requestAccounts' })) as string[];
  await adopt(f, addr);
  return 'connected';
}

export async function disconnectWallet() {
  const p = current?.provider;
  forget();
  // Wallets that support it drop the site's permission too; the rest keep it until the user removes it.
  try { await p?.request({ method: 'wallet_revokePermissions' as any, params: [{ eth_accounts: {} }] as any }); } catch {}
}

/** Asks the wallet to switch to the draft's chain, adding Robinhood Chain first if it does not know it. */
export async function ensureChain(chainId = HOME_CHAIN) {
  const p = current?.provider;
  if (!p) throw new Error('No wallet connected.');
  if (Number(await p.request({ method: 'eth_chainId' })) === chainId) return;
  const net = networkFor(chainId)!;
  try {
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(chainId) }] });
  } catch (err: any) {
    if (err?.code !== 4902 && err?.data?.originalError?.code !== 4902) throw err;
    await p.request({
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: numberToHex(chainId),
        chainName: net.name,
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpcUrls: rpcUrls(chainId),
        blockExplorerUrls: [net.explorer],
      }],
    });
  }
  set({ chainId: Number(await p.request({ method: 'eth_chainId' })) });
}

const short = (n: string) => {
  const [i, d = ''] = n.split('.');
  const frac = d.slice(0, i === '0' ? 6 : 4).replace(/0+$/, '');
  return `${Number(i).toLocaleString('en-US')}${frac ? `.${frac}` : ''}`;
};

/** ETH and, once the token is live, $NIROAD on Robinhood Chain. */
export async function balances(address: `0x${string}`) {
  const client = clientFor(HOME_CHAIN)!;
  const eth = client.getBalance({ address }).then((v) => `${short(formatEther(v))} ETH`);
  const tok = token.contract
    ? Promise.all([
        client.readContract({ address: getAddress(token.contract), abi: erc20Abi, functionName: 'balanceOf', args: [address] }),
        client.readContract({ address: getAddress(token.contract), abi: erc20Abi, functionName: 'decimals' }),
      ]).then(([raw, dec]) => `${short(formatUnits(raw, dec))} ${site.ticker}`)
    : Promise.resolve(null);
  return { eth: await eth, token: await tok };
}

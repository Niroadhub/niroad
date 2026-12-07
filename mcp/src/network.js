import { createPublicClient, defineChain, fallback, http } from 'viem';

export const NETWORKS = {
  mainnet: {
    id: 4663,
    name: 'Robinhood Chain',
    rpc: 'https://rpc.mainnet.chain.robinhood.com',
    // dRPC's keyless public endpoint, named among the providers in Robinhood's docs. Used when the
    // official RPC does not answer, for example where an ISP blocks robinhood.com.
    fallbackRpc: 'https://robinhood.drpc.org',
    explorer: 'https://robinhoodchain.blockscout.com',
  },
  testnet: {
    id: 46630,
    name: 'Robinhood Chain Testnet',
    rpc: 'https://rpc.testnet.chain.robinhood.com',
    explorer: 'https://explorer.testnet.chain.robinhood.com',
  },
};

export const DEFAULT_SIGN_URL = 'https://niroad.netlify.app/sign';

export function loadConfig(env = process.env) {
  // Configs written before the rename still say COSIGN_*; honour them so a spending limit is never dropped.
  const get = (name) => env[`NIROAD_${name}`] ?? env[`COSIGN_${name}`];
  const key = (get('NETWORK') || 'mainnet').toLowerCase();
  const base = NETWORKS[key];
  if (!base) throw new Error(`NIROAD_NETWORK must be "mainnet" or "testnet", got "${get('NETWORK')}"`);
  const custom = get('RPC_URL');
  const network = { ...base, key, rpc: custom || base.rpc, fallbackRpc: custom ? undefined : base.fallbackRpc };
  const maxEth = get('MAX_ETH') ? String(get('MAX_ETH')).trim() : null;
  const allowTo = (get('ALLOW_TO') || '')
    .split(',')
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  return {
    network,
    signUrl: (get('SIGN_URL') || DEFAULT_SIGN_URL).replace(/#.*$/, ''),
    policy: { maxEth, allowTo },
  };
}

export function makeClient(network) {
  const chain = defineChain({
    id: network.id,
    name: network.name,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [network.rpc] } },
    blockExplorers: { default: { name: 'Explorer', url: network.explorer } },
  });
  const transports = [network.rpc, network.fallbackRpc].filter(Boolean).map((url) => http(url, { timeout: 15_000 }));
  return createPublicClient({ chain, transport: transports.length > 1 ? fallback(transports) : transports[0] });
}

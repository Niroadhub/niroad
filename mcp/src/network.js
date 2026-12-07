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

export const DEFAULT_SIGN_URL = 'https://cosign-rh.netlify.app/sign';

export function loadConfig(env = process.env) {
  const key = (env.COSIGN_NETWORK || 'mainnet').toLowerCase();
  const base = NETWORKS[key];
  if (!base) throw new Error(`COSIGN_NETWORK must be "mainnet" or "testnet", got "${env.COSIGN_NETWORK}"`);
  const custom = env.COSIGN_RPC_URL;
  const network = { ...base, key, rpc: custom || base.rpc, fallbackRpc: custom ? undefined : base.fallbackRpc };
  const maxEth = env.COSIGN_MAX_ETH ? String(env.COSIGN_MAX_ETH).trim() : null;
  const allowTo = (env.COSIGN_ALLOW_TO || '')
    .split(',')
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  return {
    network,
    signUrl: (env.COSIGN_SIGN_URL || DEFAULT_SIGN_URL).replace(/#.*$/, ''),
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

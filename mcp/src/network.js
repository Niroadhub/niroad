import { createPublicClient, defineChain, http } from 'viem';

export const NETWORKS = {
  mainnet: {
    id: 4663,
    name: 'Robinhood Chain',
    rpc: 'https://rpc.mainnet.chain.robinhood.com',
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
  const network = { ...base, key, rpc: env.COSIGN_RPC_URL || base.rpc };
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
  return createPublicClient({ chain, transport: http(network.rpc, { timeout: 15_000 }) });
}

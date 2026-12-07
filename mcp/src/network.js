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

export const DEFAULT_SIGN_URL = 'https://niroadsign.com/sign';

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

const DECIMAL = /^\d+(\.\d+)?$/;

/**
 * Config for the hosted endpoint, read from the server URL's query: network, max_eth, allow_to.
 * The RPC and sign page stay fixed, so a URL cannot point drafts at another site.
 */
export function configFromQuery(params) {
  const network = (params.get('network') || 'mainnet').toLowerCase();
  if (!NETWORKS[network]) throw new Error(`network must be "mainnet" or "testnet", got "${params.get('network')}".`);
  const maxEth = params.get('max_eth')?.trim() || '';
  if (maxEth && !DECIMAL.test(maxEth)) throw new Error(`max_eth must be a decimal number such as 0.1, got "${maxEth}".`);
  const allowTo = (params.get('allow_to') || '').split(',').map((a) => a.trim()).filter(Boolean);
  const bad = allowTo.find((a) => !/^0x[0-9a-fA-F]{40}$/.test(a));
  if (bad) throw new Error(`allow_to must be 0x addresses separated by commas, got "${bad}".`);
  const config = loadConfig({ NIROAD_NETWORK: network, NIROAD_MAX_ETH: maxEth, NIROAD_ALLOW_TO: allowTo.join(',') });
  return { ...config, hosted: true, policy: { ...config.policy, names: { maxEth: 'max_eth', allowTo: 'allow_to' } } };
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

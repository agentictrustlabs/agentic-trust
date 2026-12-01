import type { Web3Auth } from '@web3auth/modal';
import {
  getChainRpcUrl,
  getSupportedChainIds,
  getWeb3AuthChainSettings,
  getWeb3AuthClientId,
} from '@agentic-trust/core';

let initialization: Promise<Web3Auth> | undefined;

async function initialize(): Promise<Web3Auth> {
  if (typeof window === 'undefined') throw new Error('Web3Auth requires a browser');
  const clientId = getWeb3AuthClientId();
  if (!clientId) throw new Error('Web3Auth client ID is not set');

  const { Web3Auth, WEB3AUTH_NETWORK } = await import('@web3auth/modal');
  const defaultChainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || '0xaa36a7');
  const defaultRpc = getChainRpcUrl(defaultChainId);
  const chains = getSupportedChainIds().map(id => {
    const settings = getWeb3AuthChainSettings(id);
    return {
      chainNamespace: settings.chainNamespace,
      chainId: settings.chainId,
      displayName: settings.displayName,
      rpcTarget: id === defaultChainId ? defaultRpc : settings.rpcTarget,
      blockExplorerUrl: settings.blockExplorerUrl ?? '',
      ticker: settings.ticker,
      tickerName: settings.tickerName,
      decimals: settings.decimals,
      logo: '',
    };
  });

  const sdk = new Web3Auth({
    clientId,
    // Returning users' wallets belong to the original project's Sapphire network.
    web3AuthNetwork: WEB3AUTH_NETWORK.SAPPHIRE_DEVNET,
    chains,
    defaultChainId: getWeb3AuthChainSettings(defaultChainId).chainId,
    uiConfig: { uxMode: 'popup' },
    initialAuthenticationMode: 'connect-only',
  });
  await sdk.init();
  return sdk;
}

function getWeb3Auth(): Promise<Web3Auth> {
  initialization ??= initialize().catch(error => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

export async function initWeb3Auth(): Promise<void> {
  await getWeb3Auth();
}

export async function loginWithSocial(provider: 'google' | 'facebook' | 'twitter' | 'github'): Promise<void> {
  const sdk = await getWeb3Auth();
  try {
    // Skip enrollment during sign-in. Web3Auth still verifies previously enrolled wallets.
    const connection = await sdk.connectTo('auth', { authConnection: provider, mfaLevel: 'none' });
    if (!connection?.ethereumProvider) throw new Error('Login cancelled');
  } catch (error) {
    if (error instanceof Error && /popup has been closed|closed by the user|user closed/i.test(error.message)) {
      throw new Error('Login cancelled');
    }
    throw error;
  }
}

export async function loginWithMetaMask(): Promise<void> {
  if (process.env.NEXT_PUBLIC_ENABLE_METAMASK === 'false') throw new Error('MetaMask login is disabled');
  const sdk = await getWeb3Auth();
  const connection = await sdk.connectTo('metamask', { chainNamespace: 'eip155' });
  if (!connection?.ethereumProvider) throw new Error('Login cancelled');
}

export async function logout(): Promise<void> {
  const sdk = await getWeb3Auth();
  if (sdk.connected) await sdk.logout();
}

export async function getUserInfo() {
  const sdk = await getWeb3Auth();
  return sdk.getUserInfo();
}

export async function isConnected(): Promise<boolean> {
  const sdk = await getWeb3Auth();
  return sdk.connected;
}

export async function getProvider() {
  const sdk = await getWeb3Auth();
  return sdk.connection?.ethereumProvider ?? null;
}

export async function getPrivateKey(): Promise<string | null> {
  const { connection } = await getWeb3Auth();
  if (connection?.connectorName !== 'auth' || !connection.ethereumProvider) return null;
  try {
    return await connection.ethereumProvider.request<never, string>({ method: 'eth_private_key' }) ?? null;
  } catch {
    return null;
  }
}

export async function ensureWeb3AuthChain(chainId: number): Promise<boolean> {
  try {
    const sdk = await getWeb3Auth();
    if (!sdk.connected) return false;
    const settings = getWeb3AuthChainSettings(chainId);
    await sdk.switchChain({ chainId: settings.chainId });
    return true;
  } catch (error) {
    console.warn('[web3auth] Could not switch chains', error);
    return false;
  }
}

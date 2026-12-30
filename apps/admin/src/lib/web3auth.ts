import type { Web3Auth, AuthLoginParams } from '@web3auth/modal';
import {
  getChainRpcUrl,
  getSupportedChainIds,
  getWeb3AuthChainSettings,
  getWeb3AuthClientId,
} from '@agentic-trust/core';

type SocialProvider = 'google' | 'facebook' | 'twitter' | 'github';

function dedicatedConnectionId(value?: string) {
  const id = value?.trim();
  // Web3Auth's built-in social connections all use this shared ID.
  return id === 'web3auth' ? undefined : id;
}

const connectionIds: Partial<Record<AuthLoginParams['authConnection'], string>> = {
  google: dedicatedConnectionId(process.env.NEXT_PUBLIC_WEB3AUTH_GOOGLE_CONNECTION_ID),
  facebook: dedicatedConnectionId(process.env.NEXT_PUBLIC_WEB3AUTH_FACEBOOK_CONNECTION_ID),
  custom: dedicatedConnectionId(process.env.NEXT_PUBLIC_WEB3AUTH_AUTH0_CONNECTION_ID),
};

function socialLoginParams(provider: SocialProvider): Partial<AuthLoginParams> {
  const nativeId = connectionIds[provider];
  if (nativeId) {
    return { authConnection: provider, authConnectionId: nativeId, mfaLevel: 'none' };
  }
  if (!connectionIds.custom) {
    throw new Error(`Agentic Trust sign-in with ${provider} is not configured.`);
  }
  return {
    authConnection: 'custom',
    authConnectionId: connectionIds.custom,
    extraLoginOptions: { connection: provider === 'google' ? 'google-oauth2' : provider },
    mfaLevel: 'none',
  };
}

let initialization: Promise<Web3Auth> | undefined;

async function initialize(): Promise<Web3Auth> {
  if (typeof window === 'undefined') throw new Error('Web3Auth requires a browser');
  const clientId = getWeb3AuthClientId();
  if (!clientId) throw new Error('Web3Auth client ID is not set');

  const { Web3Auth } = await import('@web3auth/modal');
  const network = process.env.NEXT_PUBLIC_WEB3AUTH_NETWORK?.trim();
  if (network !== 'sapphire_devnet' && network !== 'sapphire_mainnet') {
    throw new Error('Set NEXT_PUBLIC_WEB3AUTH_NETWORK to the Sapphire network of the wallet project.');
  }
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
    web3AuthNetwork: network,
    chains,
    defaultChainId: getWeb3AuthChainSettings(defaultChainId).chainId,
    uiConfig: { uxMode: 'popup' },
    initialAuthenticationMode: 'connect-only',
  });
  await sdk.init();
  // The SDK can restore a previous connector from this site's browser storage.
  if (sdk.connected && sdk.primaryConnectorName === 'auth') {
    const { authConnection, authConnectionId } = await sdk.getUserInfo();
    const expectedId = authConnection && connectionIds[authConnection];
    if (!expectedId || authConnectionId !== expectedId) await sdk.logout();
  }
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

export async function loginWithSocial(provider: SocialProvider): Promise<void> {
  const params = socialLoginParams(provider);
  const sdk = await getWeb3Auth();
  try {
    const connection = await sdk.connectTo('auth', params);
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
  const info = await sdk.getUserInfo();
  // The dedicated Auth0 connection uses sub, e.g. github|123 or google-oauth2|456.
  const strategy = info.authConnection === 'custom' ? info.userId?.split('|', 1)[0] : info.authConnection;
  return { ...info, socialAccountType: strategy === 'google-oauth2' ? 'google' : strategy };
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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sdk, createSdk } = vi.hoisted(() => {
  const sdk = {
    init: vi.fn(),
    connectTo: vi.fn(),
    switchChain: vi.fn(),
    logout: vi.fn(),
    connected: true,
    primaryConnectorName: 'auth',
    getUserInfo: vi.fn(),
    connection: { connectorName: 'auth', ethereumProvider: { request: vi.fn() } },
  };
  return { sdk, createSdk: vi.fn(() => sdk) };
});

vi.mock('@web3auth/modal', () => ({
  Web3Auth: createSdk,
  WEB3AUTH_NETWORK: { SAPPHIRE_DEVNET: 'sapphire_devnet' },
}));

vi.mock('@agentic-trust/core', () => ({
  getWeb3AuthClientId: () => 'existing-client',
  getChainRpcUrl: () => 'https://sepolia.example.com',
  getSupportedChainIds: () => [11155111, 84532],
  getWeb3AuthChainSettings: (id: number) => ({
    chainNamespace: 'eip155', chainId: '0x' + id.toString(16), rpcTarget: 'https://rpc.example.com',
    displayName: 'Test chain', ticker: 'ETH', tickerName: 'Ether', decimals: 18,
  }),
}));

describe('Web3Auth sign-in', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window', {});
    vi.stubEnv('NEXT_PUBLIC_CHAIN_ID', '11155111');
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_NETWORK', 'sapphire_devnet');
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_AUTH0_CONNECTION_ID', 'agentic-trust-auth0');
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_GOOGLE_CONNECTION_ID', '');
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_FACEBOOK_CONNECTION_ID', '');
    sdk.getUserInfo.mockResolvedValue({ authConnection: 'custom', authConnectionId: 'agentic-trust-auth0', userId: 'github|123' });
    sdk.connectTo.mockResolvedValue(sdk.connection);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('retries a failed initialization and shares the ready SDK across callers', async () => {
    const auth = await import('./web3auth');
    sdk.init.mockRejectedValueOnce(new Error('Network unavailable'));
    await expect(auth.initWeb3Auth()).rejects.toThrow('Network unavailable');
    await Promise.all([auth.initWeb3Auth(), auth.initWeb3Auth()]);
    expect(sdk.init).toHaveBeenCalledTimes(2);
    expect(createSdk).toHaveBeenLastCalledWith(expect.objectContaining({
      clientId: 'existing-client', web3AuthNetwork: 'sapphire_devnet', defaultChainId: '0xaa36a7',
      chains: [
        expect.objectContaining({ chainId: '0xaa36a7', rpcTarget: 'https://sepolia.example.com' }),
        expect.objectContaining({ chainId: '0x14a34' }),
      ],
    }));
  });

  it.each(['google', 'github', 'twitter', 'facebook'] as const)('opens %s without prompting for MFA setup', async provider => {
    const auth = await import('./web3auth');
    await auth.loginWithSocial(provider);
    expect(sdk.connectTo).toHaveBeenCalledWith('auth', {
      authConnection: 'custom', authConnectionId: 'agentic-trust-auth0',
      extraLoginOptions: { connection: provider === 'google' ? 'google-oauth2' : provider }, mfaLevel: 'none',
    });
    expect(await auth.getProvider()).toBe(sdk.connection.ethereumProvider);
  });

  it.each(['google', 'facebook'] as const)('uses an explicitly configured native %s connection', async provider => {
    vi.stubEnv(`NEXT_PUBLIC_WEB3AUTH_${provider.toUpperCase()}_CONNECTION_ID`, 'dedicated-social');
    const auth = await import('./web3auth');
    await auth.loginWithSocial(provider);
    expect(sdk.connectTo).toHaveBeenCalledWith('auth', {
      authConnection: provider, authConnectionId: 'dedicated-social', mfaLevel: 'none',
    });
  });

  it('rejects unconfigured social sign-in without selecting a shared connection', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_AUTH0_CONNECTION_ID', '');
    const auth = await import('./web3auth');
    await expect(auth.loginWithSocial('github')).rejects.toThrow('not configured');
    expect(sdk.connectTo).not.toHaveBeenCalled();
  });

  it('rejects the shared connection ID copied from the dashboard', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_GOOGLE_CONNECTION_ID', 'web3auth');
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_AUTH0_CONNECTION_ID', '');
    const auth = await import('./web3auth');
    await expect(auth.loginWithSocial('google')).rejects.toThrow('not configured');
    expect(sdk.connectTo).not.toHaveBeenCalled();
  });

  it('discards a restored wallet from the previous social connection', async () => {
    sdk.getUserInfo.mockResolvedValue({ authConnection: 'google', authConnectionId: 'previous-google' });
    const auth = await import('./web3auth');
    await auth.initWeb3Auth();
    expect(sdk.logout).toHaveBeenCalledOnce();
  });

  it('restores the dedicated connection on the selected project network', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_NETWORK', 'sapphire_mainnet');
    const auth = await import('./web3auth');
    await auth.initWeb3Auth();
    expect(createSdk).toHaveBeenCalledWith(expect.objectContaining({ web3AuthNetwork: 'sapphire_mainnet' }));
    expect(sdk.logout).not.toHaveBeenCalled();
    expect((await auth.getUserInfo()).socialAccountType).toBe('github');
  });

  it('handles a closed popup and allows another login', async () => {
    const auth = await import('./web3auth');
    sdk.connectTo.mockRejectedValueOnce(new Error('login popup has been closed by the user'));
    await expect(auth.loginWithSocial('google')).rejects.toThrow('Login cancelled');
    await auth.loginWithSocial('google');
    expect(sdk.init).toHaveBeenCalledTimes(1);
  });

  it('uses the EVM connector for MetaMask and switches registered chains', async () => {
    const auth = await import('./web3auth');
    await auth.loginWithMetaMask();
    expect(sdk.connectTo).toHaveBeenCalledWith('metamask', { chainNamespace: 'eip155' });
    expect(await auth.ensureWeb3AuthChain(84532)).toBe(true);
    expect(sdk.switchChain).toHaveBeenCalledWith({ chainId: '0x14a34' });
  });
});

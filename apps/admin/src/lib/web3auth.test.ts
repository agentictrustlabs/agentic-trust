import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sdk, createSdk } = vi.hoisted(() => {
  const sdk = {
    init: vi.fn(),
    connectTo: vi.fn(),
    switchChain: vi.fn(),
    logout: vi.fn(),
    connected: true,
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
    expect(sdk.connectTo).toHaveBeenCalledWith('auth', { authConnection: provider, mfaLevel: 'none' });
    expect(await auth.getProvider()).toBe(sdk.connection.ethereumProvider);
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

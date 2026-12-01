import { beforeEach, describe, expect, it, vi } from 'vitest';
import { zeroAddress } from 'viem';
import { addAgentNameToL1Org } from './ensClient.ts';

const { readContract, getBlock, submit } = vi.hoisted(() => ({
  readContract: vi.fn(), getBlock: vi.fn(), submit: vi.fn(),
}));
vi.mock('viem', async (original) => ({
  ...await original<typeof import('viem')>(),
  createPublicClient: () => ({ readContract, getBlock }),
}));
vi.mock('../lib/chainConfig', async (original) => ({
  ...await original<typeof import('../lib/chainConfig')>(),
  getEnsOrgAddress: () => '0x0000000000000000000000000000000000000001',
  requireChainEnvVar: () => '0x0000000000000000000000000000000000000002',
}));
vi.mock('../lib/names', () => ({ addToL1OrgPK: submit }));
vi.mock('./domainAccountProviders', () => ({}));
vi.mock('../userApps/adminApp', () => ({}));
vi.mock('../userApps/clientApp', () => ({}));
vi.mock('../userApps/providerApp', () => ({}));

const agentAddress = '0x4A7180bbc7e0f7F929E2ED0587E411AED530c7ca';
const request = { agentName: 'faith-friend', orgName: '8004-agent', agentAddress, chainId: 11155111 } as const;

describe('L1 ENS subname registration', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('reports an expired parent before any signed operation', async () => {
    const expiry = 1793302860n;
    readContract.mockResolvedValueOnce([zeroAddress, 0, 0n]).mockResolvedValueOnce(false)
      .mockResolvedValueOnce('0x0000000000000000000000000000000000000003').mockResolvedValueOnce(expiry);
    getBlock.mockResolvedValue({ timestamp: expiry + 1n });
    await expect(addAgentNameToL1Org(request)).rejects.toThrow(/8004-agent.eth expired on 2026-10-29 on Sepolia/);
    expect(submit).not.toHaveBeenCalled();
  });

  it('resumes after the subname has been assigned to this smart account', async () => {
    readContract.mockResolvedValueOnce([agentAddress, 0, 0n]);
    await expect(addAgentNameToL1Org(request)).resolves.toBe('success');
    expect(submit).not.toHaveBeenCalled();
  });

  it('preserves a subname owned by another account', async () => {
    readContract.mockResolvedValueOnce(['0x0000000000000000000000000000000000000005', 0, 0n]);
    await expect(addAgentNameToL1Org(request)).rejects.toThrow('another account');
    expect(submit).not.toHaveBeenCalled();
  });

  it.each([true, false])('requires a successful organization receipt (success=%s)', async (success) => {
    readContract.mockResolvedValueOnce([zeroAddress, 0, 0n]).mockResolvedValueOnce(true);
    submit.mockResolvedValue({ receipt: { success } });
    const result = addAgentNameToL1Org(request);
    if (success) await expect(result).resolves.toBe('success');
    else await expect(result).rejects.toThrow('reverted');
    expect(submit).toHaveBeenCalledWith({ ...request, orgName: '8004-agent.eth' });
  });
});

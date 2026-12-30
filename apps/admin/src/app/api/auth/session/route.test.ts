import { cookies } from 'next/headers';
import { afterEach, expect, it, vi } from 'vitest';
import { getSocialWalletCookieName } from '@agentic-trust/core/server';
import { GET } from './route';

vi.mock('@/lib/a2a-client', () => ({ syncAccountToATP: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

it('reads only the current social wallet project and returns its public address', async () => {
  const jar = cookies();
  vi.mocked(cookies).mockReturnValue(jar);
  const testKey = '0x' + '1'.padStart(64, '0');
  jar.set('admin_private_key', testKey);
  vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_CLIENT_ID', 'old-project');
  jar.set(getSocialWalletCookieName(), testKey);

  vi.stubEnv('NEXT_PUBLIC_WEB3AUTH_CLIENT_ID', 'new-project');
  expect((await GET()).status).toBe(401);
  jar.set(getSocialWalletCookieName(), testKey);
  expect(await (await GET()).json()).toEqual({
    authenticated: true,
    address: '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf',
  });
});

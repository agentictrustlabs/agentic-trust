import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAgent } from '@veramo/core';
import { DependencyManager } from '@credo-ts/core';
import {
  createTrqpClient,
  veramoCredentials,
  credoCredentials,
} from '../dist/index.js';

const digest = (n) => '0x' + n.repeat(64);
const at = Date.parse('2026-12-22T10:00:00Z') / 1000;
const iso = (offset) => new Date((at + offset) * 1000).toISOString();
const query = {
  entity_id: 'eip155:44:0x' + '1'.repeat(40),
  authority_id: digest('2'),
  action: 'attest',
  resource: 'https://catalog.example.invalid/EmailVerified/1',
  context: { locator: 'eip155:44:' + digest('3') },
};
const answer = {
  ...query,
  time_evaluated: iso(0),
  authorized: true,
  context: {
    'ap:decision': 'accredited',
    'ap:trqpVersion': 'ToIP TRQP v2.0',
    'ap:root': { digest: query.authority_id },
    'ap:path': [{ digest: digest('3') }],
  },
};
const registry = {
  endpoint: 'https://door.example.invalid/trqp',
  now: () => at,
};
function client(response, local = answer) {
  return createTrqpClient(
    {
      ...registry,
      async fetch(req) {
        assert.equal(req.method, 'POST');
        assert.equal(req.url, registry.endpoint + '/authorization');
        assert.equal(req.credentials, 'omit');
        assert.equal(req.redirect, 'error');
        assert.deepEqual(await req.json(), query);
        return response;
      },
    },
    { authorization: async () => local, credentialDigestOf: JSON.stringify }
  );
}
test('actual Veramo agent and Credo dependency manager register the same methods', async () => {
  const options = { registry, policy: async () => null };
  const veramo = createAgent({ plugins: [veramoCredentials(options)] });
  const manager = new DependencyManager();
  const module = credoCredentials(options);
  manager.registerModules({ ap: module });
  const api = manager.resolve(module.api);
  assert.deepEqual(veramo.availableMethods().sort(), [
    'apAccreditation',
    'apResolveIssuer',
    'apVerifyCredential',
  ]);
  for (const host of [veramo, api]) {
    await assert.rejects(
      host.apResolveIssuer({ profile: 'unconfigured' }),
      /unknown_profile/
    );
    const result = await host.apVerifyCredential({
      profile: 'unconfigured',
      format: 'vc+jwt',
      token: 'untrusted',
    });
    assert.deepEqual(result, { valid: false, reason: 'unknown_profile' });
  }
});
test('only public authorization query fields reach the registry', async () => {
  const result = await client(
    Response.json({ ...answer, message: 'remote text' })
  ).authorization({
    ...query,
    token: 'private',
    context: { ...query.context, email: 'private' },
  });
  assert.equal(result, answer);
});
test('registry outages, stale responses and mismatched independent evidence fail closed', async () => {
  for (const res of [
    Response.redirect('https://another.example.invalid'),
    Response.json(answer, { status: 503 }),
    Response.json({ ...answer, time_evaluated: iso(-60) }),
    Response.json({ ...answer, authority_id: digest('4') }),
    Response.json({ ...answer, authorized: false }),
    Response.json({
      ...answer,
      context: { ...answer.context, 'ap:path': [{ digest: digest('4') }] },
    }),
  ])
    await assert.rejects(client(res).authorization(query));
  await assert.rejects(
    client(Response.json(answer), {
      ...answer,
      authorized: false,
    }).authorization(query)
  );
  assert.throws(
    () => createTrqpClient({ endpoint: 'http://127.0.0.1/trqp' }, {}),
    /invalid_registry/
  );
});
test('recognition needs matching current policy on both sides', async () => {
  const request = {
    entity_id: digest('3'),
    authority_id: digest('2'),
    action: 'govern',
    resource: digest('1'),
  };
  const recognized = {
    ...request,
    time_evaluated: iso(0),
    recognized: true,
    context: {
      'ap:decision': 'recognized',
      'ap:trqpVersion': 'ToIP TRQP v2.0',
      'ap:policy': digest('6'),
      'ap:freshUntil': iso(15),
    },
  };
  const run = (value) =>
    createTrqpClient(
      { ...registry, fetch: async () => Response.json(value) },
      { recognition: async () => recognized }
    ).recognition(request);
  assert.equal(await run(recognized), recognized);
  for (const patch of [
    { 'ap:policy': digest('7') },
    { 'ap:freshUntil': iso(0) },
    { 'ap:decision': 'indeterminate' },
  ])
    await assert.rejects(
      run({ ...recognized, context: { ...recognized.context, ...patch } })
    );
});

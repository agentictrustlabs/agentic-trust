// Explicit offline compatibility run against built candidate Core exports and
// optional matching federation reader. Throwaway keys only, no network.
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAgent } from '@veramo/core';
import { DependencyManager } from '@credo-ts/core';
import { credoCredentials, veramoCredentials } from '../dist/index.js';

const source = process.env.AP_ISSUER_CORE;
if (!source)
  throw Error('Set AP_ISSUER_CORE to a built candidate Core checkout.');
const load = (name: string, rel = 'dist/index.js') =>
  import(pathToFileURL(resolve(source, 'packages', name, rel)).href);
const vc = await load('verifiable-credentials');
const privacy = await load('privacy-credentials');
const kit = await load('registry-kit');
const trust = await load('issuer-trust');
const { fourLinkChain, BADGE, TOWN_CHAIN, AT, caip } = await load(
  'issuer-trust',
  'test/unit/world.ts'
);
const { world, issuer, issuerUid, rootDoc, rootDigest, estateLink } =
  await fourLinkChain();
const i = world.input({
  issuer: '',
  accreditation: { uid: issuerUid, chainId: TOWN_CHAIN },
  trustedRoots: [],
});
const now = () => AT;
const deps = {
  roots: [rootDoc],
  chains: i.chains,
  documents: i.documents,
  status: i.status,
  statusOrigins: i.statusOrigins,
  now,
};
const hex = (s: string) => '0x' + s.repeat(64);
const scope = {
  role: 'issuer',
  definitionDigest: hex('1'),
  policyDigest: hex('2'),
  purpose: 'peer-verification',
  audience: 'urn:recipient',
  assurance: 'checked',
};
const policy = {
  type: 'RecognitionPolicyV1',
  localRoot: hex('3'),
  from: AT - 20,
  until: AT + 120,
  distrustedRoots: [],
  rules: [
    {
      effect: 'recognize',
      scope,
      remoteRoot: rootDigest,
      from: AT - 20,
      until: AT + 120,
    },
  ],
};
const agreement = {
  policy,
  pinnedDigest: trust.publicResourceDigest(policy),
  freshUntil: AT + 60,
};
const local = {
  authorization: (q) => trust.answerTrqp(q, deps),
  recognition: (q) => trust.answerTrqpRecognition(q, agreement, AT),
  credentialDigestOf: vc.credentialDigestOf,
};
const federation = process.env.AP_ISSUER_FEDERATION;
let reader;
if (federation) {
  const { createTrqpBinding, trqpRoute } = await import(
    pathToFileURL(resolve(federation, 'apps/door/src/trqp.ts')).href
  );
  const service = createTrqpBinding(trust, {
    authorization: async () => deps,
    recognition: async () => agreement,
    now,
  });
  reader = (request, kind) => trqpRoute(request, kind, service);
}
const registry = {
  endpoint: 'https://door.example.invalid/trqp',
  now,
  async fetch(req: Request) {
    const kind = req.url.split('/').at(-1);
    assert.ok(['authorization', 'recognition'].includes(kind));
    return reader
      ? reader(req, kind)
      : Response.json(await local[kind](await req.json()));
  },
};

async function pair() {
  const k = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify']
  );
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', k.publicKey);
  const sign = async (input) =>
    new Uint8Array(
      await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        k.privateKey,
        input
      )
    );
  return {
    jwk: { kty, crv, x, y },
    sign,
    jws: async (input) => Buffer.from(await sign(input)).toString('base64url'),
  };
}
const iso = (time: number) => new Date(time * 1000).toISOString();
const jose = await pair(),
  sd = await pair(),
  holder = await pair();
const host = 'issuer.example.invalid';
const base = 'https://' + host + '/status';
const did = kit.issuerDidWeb(host, issuer.address);
const account = caip(TOWN_CHAIN, issuer);
const facet = (suite: string, key: string, publicKeyJwk: object) => ({
  type: 'IssuerKeyFacetV1',
  suite,
  keyId: 'issuer-key:' + key + ':sample',
  subjectAgent: issuer.address,
  publicKeyJwk,
  validFrom: iso(AT - 60),
  validUntil: iso(AT + 600),
  credentialTypes: [BADGE],
});
const joseFacet = facet('es256-vc-jose', 'vc-jose', jose.jwk);
const sdFacet = facet('es256-sd-jwt', 'sd-jwt', sd.jwk);
const accreditation = { uid: issuerUid, chainId: TOWN_CHAIN };
const view = {
  accounts: [account],
  facets: [joseFacet, sdFacet],
  statusBaseUrl: base,
  accreditations: [accreditation],
};
const document = kit.buildIssuerDidDocument(
  { host, address: issuer.address },
  view
);
const recognition = {
  localRoot: policy.localRoot,
  resource: trust.recognitionResource(scope),
};
const common = {
  did,
  account,
  accreditation,
  typeId: BADGE,
  rootDigest,
  recognition,
};
const statuses = {
  revocation: base + '/revocation',
  suspension: base + '/suspension',
};
const uri = base + '/token';
const profiles = {
  jose: {
    ...common,
    keyId: joseFacet.keyId,
    format: 'vc+jwt',
    status: statuses,
  },
  sd: {
    ...common,
    keyId: sdFacet.keyId,
    format: 'dc+sd-jwt',
    status: { token: uri },
  },
};
const signVc = (body) =>
  vc.issueVcJwt(body, {
    facet: joseFacet,
    signer: { alg: 'ES256', sign: jose.sign },
  });
const index = 42;
const token = await signVc({
  '@context': ['https://www.w3.org/ns/credentials/v2'],
  type: ['VerifiableCredential', BADGE],
  issuer: did,
  validFrom: iso(AT - 10),
  validUntil: iso(AT + 180),
  credentialSubject: { verified: true },
  credentialStatus: vc.bitstringStatusEntries({
    index,
    revocationList: statuses.revocation,
    suspensionList: statuses.suspension,
  }),
});
const sdJwt = await privacy.issueSdJwt({
  format: 'dc+sd-jwt',
  issuer: did,
  keyId: sdFacet.keyId,
  vct: BADGE,
  sdClaims: { verified: true, extra: 'hidden' },
  holderPublicKeyJwk: holder.jwk,
  issuedAt: iso(AT - 10),
  expiresAt: AT + 180,
  statusList: { idx: index, uri },
  sign: sd.jws,
});
const audience = 'https://reader.example.invalid';
const claims = new Set();
let state = 'valid',
  current = true,
  badDocument = false;
const options = {
  core: { ...vc, ...privacy, ...kit },
  registry,
  trust: local,
  policy: async (ref) => profiles[ref],
  chainView: async () => view,
  document: async (url) => {
    assert.equal(url, kit.issuerDidDocumentUrl(did));
    return badDocument
      ? { ...document, id: did.replace('issuer.', 'other.') }
      : document;
  },
  async status(url: string) {
    if (url === uri) {
      const list = privacy.createTokenStatusList();
      privacy.setTokenStatus(
        list,
        index,
        { valid: 0, suspended: 2, revoked: 1 }[state]
      );
      return privacy.buildStatusListToken({
        list,
        uri,
        keyId: sdFacet.keyId,
        issuedAt: AT - 1,
        expiresAt: AT + 180,
        sign: sd.jws,
      });
    }
    const purpose = url === statuses.revocation ? 'revocation' : 'suspension';
    assert.equal(url, statuses[purpose]);
    const bits = vc.createStatusBitstring();
    if (state === (purpose === 'revocation' ? 'revoked' : 'suspended'))
      vc.setStatusBit(bits, index, true);
    return signVc(
      vc.buildStatusListCredential({
        issuerDid: did,
        listId: url,
        purpose,
        validFrom: iso(AT - 1),
        validUntil: iso(AT + 180),
        encodedList: await vc.encodeStatusList(bits),
      })
    );
  },
  current: async () => current,
  disclosure: async (_ref, id) => ({
    audience,
    nonce: id,
    claims: ['verified'],
    consume: async ({ nonce }) => claims.delete(nonce),
  }),
};
const agent = createAgent({ plugins: [veramoCredentials(options)] });
const manager = new DependencyManager();
const module = credoCredentials(options);
manager.registerModules({ ap: module });
const credo = manager.resolve(module.api);
const credential = { profile: 'jose', format: 'vc+jwt', token };
async function presentation(extra = false) {
  const nonce = crypto.randomUUID();
  claims.add(nonce);
  const jwt = await privacy.presentSdJwt({
    sdJwt,
    discloseClaims: extra ? ['verified', 'extra'] : ['verified'],
    audience,
    nonce,
    holderSign: holder.jws,
    now,
  });
  return { profile: 'sd', format: 'dc+sd-jwt', token: jwt, requestId: nonce };
}
for (const api of [agent, credo]) {
  assert.equal((await api.apResolveIssuer({ profile: 'jose' })).id, did);
  assert.equal(
    (await api.apAccreditation({ profile: 'sd' }))['ap:path'].length,
    3
  );
  const verified = await api.apVerifyCredential(credential);
  assert.equal(verified.valid, true, verified.reason);
  const p = await presentation();
  const result = await api.apVerifyCredential(p);
  assert.equal(result.valid, true, result.reason);
  assert.deepEqual({ ...result.claims }, { verified: true });
  assert.equal((await api.apVerifyCredential(p)).valid, false);
  assert.equal(
    (await api.apVerifyCredential(await presentation(true))).valid,
    false
  );
  current = false;
  assert.equal((await api.apVerifyCredential(credential)).valid, false);
  current = true;
  badDocument = true;
  assert.equal((await api.apVerifyCredential(credential)).valid, false);
  badDocument = false;
}
for (const status of ['suspended', 'valid', 'revoked']) {
  state = status;
  for (const api of [agent, credo]) {
    for (const input of [credential, await presentation()]) {
      const r = await api.apVerifyCredential(input);
      assert.equal(r.valid, state === 'valid', r.reason);
      if (state !== 'valid') assert.equal(r.reason, 'credential_' + state);
    }
  }
}
world.setStatus(estateLink, 'suspension');
for (const api of [agent, credo])
  await assert.rejects(
    api.apAccreditation({ profile: 'jose' }),
    /unaccredited/
  );
console.log(
  'Veramo and Credo verified did:web, signed VC-JWT and SD-JWT, current status, direct recognition and accreditation.'
);

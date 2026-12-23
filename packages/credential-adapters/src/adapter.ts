import {
  check,
  createTrqpClient,
  Refused,
  type LocalTrust,
  type TrustTransport,
} from './trqp.js';

export interface ResolvedDocument {
  id: string;
  assertionMethod: string[];
  verificationMethod: readonly object[];
  alsoKnownAs: readonly string[];
  service?: readonly object[];
}

type Hex = `0x${string}`;
export type Format = 'vc+jwt' | 'dc+sd-jwt';
export interface IssuerPolicy {
  did: string;
  account: string;
  rootDigest: Hex;
  accreditation: { chainId: number; uid: Hex };
  typeId: string;
  keyId: string;
  format: Format;
  /** A direct recognition rule is required when relying on another trust root. */
  recognition?: { localRoot: Hex; resource: Hex };
  status: { revocation: string; suspension: string } | { token: string };
}
export interface Facet {
  type: 'IssuerKeyFacetV1';
  subjectAgent: Hex;
  keyId: string;
  suite:
    | 'es256-vc-jose'
    | 'es256-sd-jwt'
    | 'bbs-bls12381-g2'
    | 'ed25519-di'
    | 'anoncreds-cl';
  publicKeyJwk?: Record<string, unknown>;
  credentialTypes?: string[];
  validFrom: string;
  validUntil?: string;
}
export interface ChainView {
  accounts: readonly string[];
  accreditations: readonly { chainId: number; uid: Hex }[];
  facets: readonly Facet[];
  statusBaseUrl?: string;
}
type Resolution =
  | { ok: true; facet: Facet }
  | { ok: false; reason: 'issuer_binding_invalid' };
type Challenge = { audience: string; nonce: string };
export interface Disclosure extends Challenge {
  claims: string[];
  consume(challenge: Challenge): Promise<boolean>;
}
export interface CoreVerifier {
  issuerDidDocumentUrl(did: string): string;
  verifyIssuerDidDocument(
    document: unknown,
    view: ChainView & { expectedIssuerDid: string }
  ): { ok: true; issuer: Hex } | { ok: false };
  verifyVcJwt(
    jwt: string,
    opts: {
      expectedIssuerDid: string;
      nowMs: number;
      resolveFacet(
        keyId: string,
        context: { issuerDid: string; issuerAddress: Hex }
      ): Promise<Resolution>;
      fetchStatusList(url: string): Promise<string>;
    }
  ): Promise<
    | { valid: false; reason: string }
    | {
        valid: true;
        statusChecked: boolean;
        issuerDid: string;
        credential: Record<string, unknown>;
        credentialDigest: Hex;
      }
  >;
  verifySdJwtPresentation(opts: {
    walletIssuer: { did: string; agent: Hex; keyId: string };
    audience: string;
    nonce: string;
    requestedClaims: string[];
    credentialTypes: string[];
    presentation: string;
    now(): number;
    isTrustedIssuer(issuer: Hex, type: string): Promise<boolean>;
    resolveIssuerKey(keyId: string): Promise<Resolution>;
    consumeChallenge(challenge: Challenge): Promise<boolean>;
    statusListsByIssuer: Record<string, string[]>;
    fetchStatusListToken(url: string): Promise<string>;
  }): Promise<{
    valid: boolean;
    reason: string;
    challengeConsumed?: boolean;
    claims?: Record<string, unknown>;
  }>;
}

export interface AdapterOptions {
  core: CoreVerifier;
  registry: TrustTransport;
  trust: LocalTrust;
  /** Selection by an opaque approved profile name. No trust inputs come from a token. */
  policy(profile: string): Promise<IssuerPolicy | null>;
  /** Read live, signature-checked facet bindings and current on-chain service metadata. */
  chainView(policy: IssuerPolicy): Promise<ChainView>;
  document(url: string): Promise<unknown>;
  /** Read a current, independently authenticated publication for an exact pinned list. */
  status(url: string): Promise<string>;
  /** Additional protected-role, consent and recognition policy, checked on each use. */
  current(profile: string, policy: IssuerPolicy): Promise<boolean>;
  /** Load an approved request from the verifier's private store. */
  disclosure(profile: string, requestId: string): Promise<Disclosure | null>;
}
export type Selection = { profile: string };
export type Verification = Selection &
  (
    | { format: 'vc+jwt'; token: string }
    | { format: 'dc+sd-jwt'; token: string; requestId: string }
  );

export function createCredentialMethods(options: AdapterOptions) {
  const { core } = options;
  const trqp = createTrqpClient(options.registry, options.trust);
  const now = options.registry.now ?? (() => Math.floor(Date.now() / 1000));

  async function resolve(profile: string) {
    check(
      typeof profile === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(profile),
      'unknown_profile'
    );
    const p = structuredClone(await options.policy(profile));
    check(
      p &&
        /^eip155:[1-9]\d*:0x[a-f0-9]{40}$/.test(p.account) &&
        p.account.startsWith('eip155:' + p.accreditation.chainId + ':'),
      'unknown_profile'
    );
    const url = core.issuerDidDocumentUrl(p.did);
    const [document, live] = await Promise.all([
      options.document(url),
      options.chainView(structuredClone(p)),
    ]);
    const view = structuredClone(live);
    const doc = structuredClone(document) as ResolvedDocument;
    const verified = core.verifyIssuerDidDocument(doc, {
      ...view,
      expectedIssuerDid: p.did,
    });
    check(
      verified.ok &&
        doc.id === p.did &&
        p.account.endsWith(':' + verified.issuer) &&
        view.accounts.includes(p.account) &&
        view.accreditations.some(
          (link) =>
            link.uid === p.accreditation.uid &&
            link.chainId === p.accreditation.chainId
        ) &&
        doc.assertionMethod.includes(p.did + '#' + p.keyId),
      'issuer_binding_invalid'
    );
    const facet = view.facets.find((f) => f.keyId === p.keyId);
    const at = now() * 1000;
    check(
      facet &&
        facet.subjectAgent.toLowerCase() === verified.issuer &&
        facet.suite ===
          (p.format === 'vc+jwt' ? 'es256-vc-jose' : 'es256-sd-jwt') &&
        facet.credentialTypes?.includes(p.typeId) &&
        Date.parse(facet.validFrom) <= at &&
        (facet.validUntil === undefined || Date.parse(facet.validUntil) > at),
      'issuer_key_unavailable'
    );
    return { p, doc, facet, agent: verified.issuer };
  }

  async function accredited(profile: string, p: IssuerPolicy) {
    if (p.recognition)
      await trqp.recognition({
        action: 'govern',
        entity_id: p.rootDigest,
        authority_id: p.recognition.localRoot,
        resource: p.recognition.resource,
      });
    const answer = await trqp.authorization({
      entity_id: p.account,
      authority_id: p.rootDigest,
      action: 'attest',
      resource: p.typeId,
      context: {
        locator:
          'eip155:' + p.accreditation.chainId + ':' + p.accreditation.uid,
      },
    });
    check(
      (await options.current(profile, structuredClone(p))) === true,
      'grant_unavailable'
    );
    return answer.context;
  }

  async function verify(input: Verification) {
    const { profile, token, format } = input;
    check(
      typeof token === 'string' &&
        token.length > 0 &&
        token.length <= 128 * 1024,
      'invalid_input'
    );
    const { p, facet, agent } = await resolve(profile);
    check(p.format === format, 'suite_mismatch');
    const key = async (id: string): Promise<Resolution> =>
      id === p.keyId
        ? { ok: true, facet }
        : { ok: false, reason: 'issuer_binding_invalid' };
    if (format === 'vc+jwt') {
      const lists = p.status;
      check(
        'revocation' in lists && lists.revocation !== lists.suspension,
        'invalid_profile'
      );
      const verified = await core.verifyVcJwt(token, {
        expectedIssuerDid: p.did,
        nowMs: now() * 1000,
        resolveFacet: async (id, ctx) =>
          ctx.issuerDid === p.did && ctx.issuerAddress === agent
            ? key(id)
            : { ok: false, reason: 'issuer_binding_invalid' },
        fetchStatusList: async (url) => {
          check(
            url === lists.revocation || url === lists.suspension,
            'status_unresolved'
          );
          return options.status(url);
        },
      });
      if (!verified.valid) throw new Refused(verified.reason);
      const { type, credentialStatus: entries } = verified.credential;
      check(
        verified.issuerDid === p.did &&
          Array.isArray(type) &&
          type.length === 2 &&
          type[0] === 'VerifiableCredential' &&
          type[1] === p.typeId,
        'credential_type_mismatch'
      );
      check(
        verified.statusChecked &&
          Array.isArray(entries) &&
          entries.length === 2 &&
          entries[0].statusListIndex === entries[1].statusListIndex &&
          ['revocation', 'suspension'].every((purpose) =>
            entries.some(
              (entry) =>
                entry.statusPurpose === purpose &&
                entry.statusListCredential ===
                  (purpose === 'revocation'
                    ? lists.revocation
                    : lists.suspension)
            )
          ),
        'status_unresolved'
      );
      await accredited(profile, p);
      return {
        valid: true as const,
        issuer: p.did,
        type: p.typeId,
        digest: verified.credentialDigest,
      };
    }
    check(
      format === 'dc+sd-jwt' &&
        'token' in p.status &&
        typeof input.requestId === 'string' &&
        input.requestId.length > 0 &&
        input.requestId.length <= 256,
      'invalid_request'
    );
    const { token: list } = p.status;
    const request = await options.disclosure(profile, input.requestId);
    check(request && request.claims.length > 0, 'disclosure_denied');
    const { audience, nonce } = request;
    const result = await core.verifySdJwtPresentation({
      walletIssuer: { did: p.did, agent, keyId: p.keyId },
      presentation: token,
      now,
      audience,
      nonce,
      requestedClaims: [...request.claims],
      credentialTypes: [p.typeId],
      resolveIssuerKey: key,
      statusListsByIssuer: { [agent]: [list] },
      fetchStatusListToken: async (url) => {
        check(url === list, 'status_unresolved');
        return options.status(url);
      },
      isTrustedIssuer: async (issuer, type) => {
        if (issuer.toLowerCase() !== agent || type !== p.typeId) return false;
        await accredited(profile, p);
        return true;
      },
      consumeChallenge: async (challenge) =>
        challenge.audience === audience &&
        challenge.nonce === nonce &&
        (await options.current(profile, structuredClone(p))) === true &&
        (await request.consume(challenge)) === true,
    });
    if (!result.valid) throw new Refused(result.reason);
    check(
      result.challengeConsumed === true && result.claims,
      'challenge_required'
    );
    return {
      valid: true as const,
      issuer: p.did,
      type: p.typeId,
      claims: result.claims,
    };
  }

  return {
    async apResolveIssuer({ profile }: Selection) {
      return (await resolve(profile)).doc;
    },
    async apAccreditation({ profile }: Selection) {
      return accredited(profile, (await resolve(profile)).p);
    },
    async apVerifyCredential(input: Verification) {
      try {
        return await verify(structuredClone(input));
      } catch (error) {
        return {
          valid: false as const,
          reason:
            error instanceof Refused
              ? error.message
              : 'verification_unavailable',
        };
      }
    },
  };
}
export type CredentialMethods = ReturnType<typeof createCredentialMethods>;

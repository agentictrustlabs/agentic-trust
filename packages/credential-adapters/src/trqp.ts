// ToIP TRQP v2 authorization and recognition are evidence. Each relying
// party re-evaluates the same question using local, independently pinned data.
export interface TrqpQuery {
  entity_id: string;
  authority_id: string;
  resource: string;
  action: 'attest' | 'govern';
  context?: { locator: string };
}
export interface TrqpAnswer {
  entity_id: string;
  authority_id: string;
  action: string;
  resource: string;
  time_evaluated: string;
  authorized?: boolean;
  recognized?: boolean;
  context: {
    'ap:decision': string;
    'ap:trqpVersion': string;
    'ap:root'?: { digest: string };
    'ap:path'?: readonly object[];
    'ap:policy'?: string;
    'ap:freshUntil'?: string;
  };
}
export type LocalTrust = {
  /** Core answerTrqp bound to verifier-selected roots, chains, grant
   * documents, status origins and the local clock. */
  authorization(query: TrqpQuery): Promise<TrqpAnswer>;
  /** Core answerTrqpRecognition bound to the current recognition policy. */
  recognition(query: TrqpQuery): TrqpAnswer | Promise<TrqpAnswer>;
  credentialDigestOf(value: object): string;
};
export interface TrustTransport {
  /** Verifier-pinned public endpoint, normally https://door.host/trqp */
  endpoint: string;
  /** The operator controls egress, including DNS and network allow lists. */
  fetch(request: Request): Promise<Response>;
  now?: () => number;
}
export class Refused extends Error {}
export function check(ok: unknown, code: string): asserts ok {
  if (!ok) throw new Refused(code);
}
const hash = (s: unknown): s is string =>
  typeof s === 'string' && /^0x[0-9a-f]{64}$/.test(s);
const evaluate = (date: string) => Date.parse(date) / 1000;
async function read(response: Response): Promise<TrqpAnswer> {
  check(
    response.status === 200 &&
      !response.redirected &&
      response.body &&
      response.headers
        .get('content-type')
        ?.split(';')[0]
        ?.trim()
        .toLowerCase() === 'application/json',
    'registry_unavailable'
  );
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  let part = await reader.read();
  while (!part.done) {
    const { value } = part;
    bytes += value.byteLength;
    if (bytes > 128 * 1024) {
      await reader.cancel();
      throw new Refused('registry_oversized');
    }
    text += decoder.decode(value, { stream: true });
    part = await reader.read();
  }
  return JSON.parse(text + decoder.decode());
}

export function createTrqpClient(transport: TrustTransport, local: LocalTrust) {
  const endpoint = new URL(transport.endpoint);
  check(
    endpoint.protocol === 'https:' &&
      !endpoint.search &&
      !endpoint.hash &&
      !endpoint.username &&
      !endpoint.password &&
      endpoint.href === transport.endpoint &&
      endpoint.pathname === '/trqp',
    'invalid_registry'
  );
  const now = transport.now ?? (() => Math.floor(Date.now() / 1000));
  async function compare(
    input: TrqpQuery,
    kind: 'authorization' | 'recognition'
  ) {
    const query = structuredClone(input);
    const url = endpoint.origin + '/trqp/' + kind;
    check(
      hash(query.authority_id) &&
        typeof query.resource === 'string' &&
        !!query.resource &&
        typeof query.entity_id === 'string' &&
        !!query.entity_id &&
        (kind === 'authorization'
          ? query.action === 'attest' &&
            /^eip155:[1-9]\d*:0x[0-9a-f]{64}$/.test(
              query.context?.locator ?? ''
            )
          : query.action === 'govern' &&
            hash(query.entity_id) &&
            hash(query.resource)),
      'invalid_query'
    );
    // Only the public query crosses this boundary. Never send a presentation,
    // issuer key, challenge, selector list or authentication header here.
    const remote = await read(
      await transport.fetch(
        new Request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
          body: JSON.stringify({
            entity_id: query.entity_id,
            authority_id: query.authority_id,
            action: query.action,
            resource: query.resource,
            ...(kind === 'authorization'
              ? { context: { locator: query.context!.locator } }
              : {}),
          }),
        })
      )
    );
    const verified = await local[kind](structuredClone(query));
    const at = now();
    for (const response of [remote, verified]) {
      const time = evaluate(response.time_evaluated);
      check(
        response.entity_id === query.entity_id &&
          response.authority_id === query.authority_id &&
          response.resource === query.resource &&
          response.action === query.action &&
          response.context['ap:trqpVersion'] === 'ToIP TRQP v2.0' &&
          Number.isSafeInteger(at) &&
          Number.isSafeInteger(time) &&
          at >= time &&
          at - time <= 30,
        'registry_response_mismatch'
      );
      if (kind === 'authorization') {
        check(
          response.authorized === true &&
            response.context['ap:decision'] === 'accredited' &&
            response.context['ap:root']?.digest === query.authority_id &&
            response.context['ap:path']?.length,
          'unaccredited'
        );
      } else {
        check(
          response.recognized === true &&
            response.context['ap:decision'] === 'recognized' &&
            hash(response.context['ap:policy']) &&
            evaluate(response.context['ap:freshUntil'] ?? '') > at,
          'unrecognized'
        );
      }
    }
    if (kind === 'authorization') {
      const evidence = (r: TrqpAnswer) =>
        local.credentialDigestOf({
          path: r.context['ap:path'],
          root: r.context['ap:root'],
        });
      check(evidence(remote) === evidence(verified), 'registry_path_mismatch');
    } else
      check(
        remote.context['ap:policy'] === verified.context['ap:policy'],
        'recognition_policy_mismatch'
      );
    return verified;
  }
  return {
    authorization: (query: TrqpQuery) => compare(query, 'authorization'),
    recognition: (query: TrqpQuery) => compare(query, 'recognition'),
  };
}

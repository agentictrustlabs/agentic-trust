import type { IAgentPlugin } from '@veramo/core';
import type { ApiModule } from '@credo-ts/core';
import { createCredentialMethods, type AdapterOptions } from './adapter.js';
export * from './adapter.js';
export {
  createTrqpClient,
  type TrqpAnswer,
  type TrqpQuery,
  type LocalTrust,
  type TrustTransport,
} from './trqp.js';

export function veramoCredentials(options: AdapterOptions) {
  return { methods: createCredentialMethods(options) } satisfies IAgentPlugin;
}

export function credoCredentials(options: AdapterOptions) {
  // Credo registers the API as context-scoped. Do not share a verifier,
  // presentation, nonce cache or grant result between API instances.
  class CredentialApi {
    readonly #methods = createCredentialMethods(options);
    readonly apResolveIssuer = this.#methods.apResolveIssuer;
    readonly apAccreditation = this.#methods.apAccreditation;
    readonly apVerifyCredential = this.#methods.apVerifyCredential;
  }
  return {
    api: CredentialApi,
    register() {
      /* No wallet, key service or storage provider is replaced. */
    },
  } satisfies ApiModule;
}

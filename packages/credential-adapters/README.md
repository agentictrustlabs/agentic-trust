# Agentic Primitives credential adapters

Use the same verification policy in a Veramo agent or a Credo module. A profile name selects a relying party’s own issuer record, live chain readers, credential type, status lists and accreditation root. A wallet supplies a signed credential or holder-bound presentation. The framework receives a verification result. The protected request and any transaction authority remain with the host.

## Install the module

From the repository root, install with pnpm and run `pnpm --filter @agentic-trust/credential-adapters build`. The host provides its framework peer and the matching Agentic Primitives package exports. The adapters keep no signing key, wallet or credential database.

```ts
import { createAgent } from '@veramo/core'
import { credoCredentials, veramoCredentials } from '@agentic-trust/credential-adapters'
import type { AdapterOptions, CredentialMethods } from '@agentic-trust/credential-adapters'

function register(options: AdapterOptions) {
  const veramo = createAgent<CredentialMethods>({ plugins: [veramoCredentials(options)] })
  // Add this entry to the receiving Credo agent's modules map.
  const modules = { ap: credoCredentials(options) }
  return { veramo, modules }
}
```

Use the methods directly on Veramo or on the registered Credo agent’s `modules.ap` API.

```ts
const doc = await api.apResolveIssuer({ profile: 'mailbox-vc' })
const evidence = await api.apAccreditation({ profile: 'mailbox-vc' })
const badge = await api.apVerifyCredential({
  profile: 'mailbox-vc', format: 'vc+jwt', token: signedCredential,
})
const proof = await api.apVerifyCredential({
  profile: 'mailbox-sd', format: 'dc+sd-jwt', requestId, token: walletPresentation,
})
```

`apResolveIssuer` compares the exact did:web document with the live chain view, including the approved host, account, assertion method and accreditation locator. `apAccreditation` sends a public authorization query to the pinned TRQP endpoint. It repeats the walk against local readers and compares the root and evidence path. A profile that recognizes another trust root also requires matching, current recognition policies. Missing evidence or a disagreement stops verification.

`apVerifyCredential` returns a digest for a signed W3C credential after checking both signed Bitstring lists. For an SD-JWT presentation it checks the Token Status List, exact requested claims, audience, nonce and holder key. It returns only the approved disclosures after the challenge has been consumed. A negative result carries a reason. The receiving application checks the subject, profile constraints and current delegation before coordinating an action.

## Connect the verifier

Supply the capabilities in [AdapterOptions](src/adapter.ts) from trusted application configuration.

- Set `core` to the exported functions from `@agenticprimitives/registry-kit`, `@agenticprimitives/verifiable-credentials` and `@agenticprimitives/privacy-credentials`. Use one compatible version set and separate ES256 facets for VC-JWT and SD-JWT.
- Set `registry.endpoint` to a fixed HTTPS base ending in `/trqp`. Its fetch implementation enforces public egress rules and the provided timeout. Supply the same Unix-seconds clock to the local readers. Bind `trust.authorization` and `trust.recognition` to `@agenticprimitives/issuer-trust` functions `answerTrqp` and `answerTrqpRecognition` with independent local pins. Use `credentialDigestOf` from verifiable-credentials for evidence comparison.
- Load approved issuer records in `policy`. Resolve live facet attestations and account bindings in `chainView`. The `document` and `status` readers accept approved HTTPS origins, reject redirects, bound response size and check freshness. Verify the current status publication revision before returning signed list bytes.
- Scope each module to a relying party. In `current`, recheck the applicable protected grant, recognition and consent. In `disclosure`, load the approved audience, selectors and nonce for the exact profile and request. Consume the challenge atomically against the same active request in the verifier’s store.

## Exercise interoperability

Run `pnpm --filter @agentic-trust/credential-adapters test` for both framework registrations and the TRQP transport tests. For a full offline run from this package directory, set `AP_ISSUER_CORE` to a matching checkout with its packages built. Set `AP_ISSUER_FEDERATION` to the matching federation checkout to include the HTTP door and private reader.

```sh
pnpm build
"$AP_ISSUER_CORE/node_modules/.bin/tsx" test/core.mts
```

The [offline example](test/core.mts) creates synthetic issuers and a holder, verifies signed credentials through each framework, changes status, alters the DID document, replays a presentation and suspends an intermediate accreditation.

# Sensitive data flows and cryptographic evidence

[JOV-16462](https://linear.app/jovie/issue/JOV-16462/pqc-inventory-sensitive-data-flows-and-verify-cryptographic-coverage) · Internal · Source review 2026-12-06 · Security and Infrastructure

## Coverage on 2026-12-06

The first inventory covers 16 transport or infrastructure boundaries and eight
application cryptography use groups. Each ID denotes one inventory row, not
one hostname, client build, or certificate. Of the 16 transport rows, **0
verified hybrid, 0 verified classical, 14 unknown and 2 unavailable**.
Application crypto has eight source-reviewed groups, zero deployment-bound
lifecycle verifications and zero authorized legacy record counts. The estate
denominator remains unresolved until service owners enumerate client builds,
deployment rings, destination aliases and provider-managed hops. Split each
row into environment, runtime build and destination before certifying it.

`Unknown` means there is no usable observation for the identified scope.
`Unavailable` means the recorded probe could not observe key agreement. Rank 1
covers long-lived or broadly exposed data and privileged access. Rank 2 covers
bounded credentials or provider-specific private flows. Rank 3 covers
telemetry with expected filtering. Lifetimes below are proposed prioritization
inputs, pending owner confirmation. They describe how long secrecy matters
even if a captured session outlives its token.

## Transport and infrastructure boundaries

| ID | Rank | Boundary, scope and owner | Destination and runtime binding | Data and confidentiality lifetime | State and review condition |
| --- | --- | --- | --- | --- | --- |
| edge-prod | 1 | Browser → public edge, prod, Web Platform | `jov.ie:443`, HTTPS, supported browsers → public ingress | Session and creator/customer data; session lifetime for credentials, years for private content | Unavailable from Cloud. Web Platform captures fresh browser connections per supported engine, with browser version and TCP/QUIC transport. |
| edge-stage | 2 | Browser → public edge, staging, Web Platform | `staging.jov.ie:443`, HTTPS; verify effective ring | Session and fixtures; session lifetime, years if real data is in scope | Unavailable from Cloud. Match ring binding and repeat browser probes with fresh profiles. |
| edge-native | 1 | Native clients → public edge, prod, Native | Jovie HTTPS base URL per signed iOS/macOS/desktop build; resolve effective client transport and aliases | Session, private content and voice; session lifetime to years | Unknown. Native captures actual supported OS/app combinations and reconciles redirects and destination aliases with prod. |
| edge-origin | 1 | Edge → origin, prod/staging, Infrastructure | Provider-managed Vercel ingress → application origin, with any upstream Cloudflare termination and origin TLS mode to reconcile | Same private traffic as ingress; years | Unknown. Infrastructure binds effective topology and per-hop handshake evidence, or records provider-managed evidence separately. |
| db-ws | 1 | Web runtime → Neon, prod/staging/preview, Database | Node `@neondatabase/serverless` Pool and `ws`; endpoint resolves from effective DB config and driver proxy behavior | SQL, PII, auth and finance; years | Unknown. Bind exact deployment/role using JOV-6275, then observe the already-used fresh WebSocket connection from that Node runtime. |
| db-internal | 1 | Neon proxy → compute/storage, prod/staging, Database | Neon-managed hop; region, route and transport unresolved | Same database contents and credentials; years | Unknown. Database requests a scoped provider attestation for exact project topology, with limitations. |
| ai-web | 1 | Web runtime → AI gateway/providers, prod, AI Platform | Effective SDK/provider route including fallback, HTTPS or WebSocket per feature; host/config unresolved | Prompts, voice and tool context; years for private content | Unknown. Resolve effective routes and measure each outbound runtime hop using synthetic data. |
| ai-internal | 1 | AI gateway → model provider, prod, AI Platform | Provider-managed destinations per route/model; transport unresolved | Prompts, tool results and voice; years for private content | Unknown. Match each active route to provider evidence and record onward retention/transport scope. |
| connector-google | 2 | Web runtime → Google, prod, Integrations | HTTPS to `oauth2.googleapis.com`, `www.googleapis.com`, `youtubeanalytics.googleapis.com` from Google Calendar/YouTube clients | OAuth credentials, calendar and analytics; grant life to years | Unknown. Resolve deployed connector scopes and measure fresh client connections per host. |
| connector-other | 2 | Web runtime → other connectors, prod, Integrations | HTTPS per enabled SDK/connector, including Spotify; effective host list unresolved | OAuth credentials and private connector data; grant life to years | Unknown. Expand by enabled connector, token/API host and callback ingress, then measure each client. |
| object-storage | 1 | Web/client → object store, prod, Storage | Vercel Blob SDK and presigned upload/download URLs; effective store hostname and direct-client paths unresolved | Private assets and access URLs; URL expiry to years | Unknown. Resolve stores, client/server paths, signing and backing-store boundaries, then verify fresh sessions for each. |
| telemetry | 3 | Web/browser → telemetry, prod, Observability | Sentry runtime SDK and configured DSN host; other sinks and relays unresolved | Filtered diagnostics and identifiers; retention window, years if private values enter events | Unknown. Enumerate egress and provider relays and verify negotiated groups and redaction at the deployed configuration. |
| backup-restore | 1 | Provider backup, replication and restore, prod, Database | Neon-managed project/branch routes, restore and any off-provider copies; destination and key ownership unresolved | Full database history; recovery retention and years for private data | Unknown. Reuse JOV-6275 effective recovery scope and verify encryption/key availability in an authorized isolated restore. |
| account-export | 1 | Web → requester, prod, Privacy | HTTPS account export via `/api/account/export`; storage/copy paths require separate inventory if used | Account data including PII; years | Unknown. Map authorization and download path with synthetic account data and bind to edge and origin observations. |
| summer-egress | 1 | Summer runtime outbound, production workers, Fleet | Actual worker generation and destinations for DB, AI, connectors, storage and telemetry unresolved | Private work context, tokens and artifacts; grant lifetime to years | Unknown. Fleet expands from deployed worker manifests and egress metadata, then measures with the actual runtime and synthetic work. |
| admin-access | 1 | Operator → control plane and hosts, prod, Infrastructure | GitHub/Vercel/Neon admin HTTPS and any Summer SSH/bastion routes; effective endpoints and SSH implementations unresolved | Privileged credentials and operational records; credential lifetime to years | Unknown. Enumerate approved entry points, measure fresh admin TLS and negotiated SSH KEX per supported client, bind host authentication evidence separately. |

The [Neon client](../../apps/web/lib/db/client/connection.ts) sets
`neonConfig.webSocketConstructor = ws` and uses a Pool. Resolve the actual
redacted host, port and WebSocket routing for each ring from effective config
and the installed driver. Record the Node/OpenSSL and driver versions and
whether any proxy terminates TLS. Capture the selected group for the actual
socket, with hostname verification and session resumption status. An
HTTP-only provider probe or PostgreSQL TCP handshake would scope a different
connection.

## Public-edge observation

Verifier was the Codex Cloud task shell running OpenSSL 3.5.7. The observation
window began at 03:35:29 UTC on 2026-12-06. Scope was TCP/443 with SNI and
hostname verification from this runner. Each attempt used a separate process
without supplying a cached session. No HTTP request, auth header or cookie
was sent. Deployment and effective ingress config identities were unavailable.

| Row | Attempts | Sanitized result | Negotiated group |
| --- | ---: | --- | --- |
| edge-prod | 2 | Two TCP connection refusals before TLS | Unavailable |
| edge-stage | 2 | One name lookup failure and one TCP connection refusal before TLS | Unavailable |

Reproduce the same limited observation from an approved egress point:

```sh
for host in jov.ie staging.jov.ie; do
  for attempt in 1 2; do
    timeout 8 openssl s_client -brief -connect "$host:443" \
      -servername "$host" -verify_hostname "$host" -verify_return_error </dev/null
  done
done
```

Keep only timestamp, destination, runtime, verification outcome, transport,
resumption state and selected key agreement. Evidence for hybrid requires a
completed verified fresh connection that reports the selected hybrid group,
such as X25519MLKEM768. Record a reported classical group as classical and a
successful handshake without a readable selected group as unknown. Certificate
authentication and key agreement have separate evidence. Provider capability
references are background for planning. No scoped provider attestation was
collected. [Vercel encryption](https://vercel.com/docs/cdn-security/encryption) ·
[Cloudflare PQC](https://developers.cloudflare.com/ssl/post-quantum-cryptography/)

## Application cryptography and legacy exposure

| ID | Rank | Source use, classification and owner | Required review |
| --- | --- | --- | --- |
| key-connector | 1 | [Connector vault](../../apps/web/lib/connectors/token-vault.ts), access and refresh tokens; Integrations; grant life | Count null, legacy-shape and envelope-shape populations per field/ring. Review active key inventory and grant reissue capability. |
| key-presave | 2 | [Spotify](../../apps/web/app/api/pre-save/spotify/callback/route.ts) access/refresh and [Apple Music](../../apps/web/app/api/pre-save/apple/route.ts) user tokens; Integrations; grant life | Count per provider/token field and reconcile refresh, expiry and revocation. |
| key-pixels | 2 | [Pixel configuration](../../apps/web/app/api/dashboard/pixels/route.ts), Facebook and TikTok tokens, Google API secret; Integrations; credential lifetime | Count per credential and verify replacement and retirement paths. |
| key-device | 2 | [iOS push](../../apps/web/lib/notifications/ios-push-devices.ts), device tokens; Native; subscription lifetime | Count active/disabled device records by shape, verify re-registration on retirement. |
| key-royalty | 1 | [Royalty repository](../../apps/web/lib/finance/royalty-repository.ts), evidence; Finance; years | Count evidence envelopes and exercise authorized synthetic restore before retiring a key. |
| key-other-pii | 2 | [Waitlist jobs](../../apps/web/lib/waitlist/email-jobs.ts), [winback jobs](../../apps/web/lib/waitlist/winback.server.ts) and [tour dates](<../../apps/web/app/app/(shell)/dashboard/tour-dates/actions.ts>), unsubscribe token and provider API key; Growth and Integrations; token/credential lifetime | Count each field independently, including queued payload formats, and validate token expiry or replacement paths. |
| key-link | 2 | [Signed and encrypted links](../../apps/web/lib/utils/url-encryption.server.ts), private link contents and HMAC-SHA256 integrity; Web Platform; link TTL and lifetime of private contents | Inventory token purposes, version, key separation and overlap required by outstanding links. |
| key-webhook | 2 | [Webhook handlers](../../apps/web/app/api/webhooks), provider MAC/SDK verification; Integrations; signing credential life | Reconcile enabled endpoints with algorithm, key ownership, replay window and rotation overlap. Record signature verification independently of transport. |

The first six use groups depend on [shared PII encryption](../../apps/web/lib/utils/pii-encryption.ts).
It derives an AES-256-GCM key with scrypt from `PII_ENCRYPTION_KEY` and writes
`iv:authTag:ciphertext` without key ID or format version. The read path accepts
values outside the three-part shape as legacy. Source requires the key in
production/preview and permits keyless development/test writes under the stated
conditions. Effective secret versions, provisioning, access, rotation,
retirement and restore availability remain unverified. JOV-16463 owns format
versioning and rotation, and JOV-16465 owns restore evidence.

Use authorized aggregate-only reads scoped by effective database identity and
approved field inventory. Record total, null/empty, non-envelope shape and
candidate envelope shape. Shape alone cannot prove encryption or readability.
Keep count access restricted and suppress identifying small cells. A trusted
verifier can record aggregate authentication results only under separate
authorization for controlled verification. No production rows were queried for
this slice.

## Evidence binding and remaining slices

This source projection uses reviewed revision `376204f72faf1cb89e9e8a0d0de1464e5db2c570`.
For a registry submission, bind each stable row ID to its object revision and
exact environment/client/destination scope. Use an immutable artifact digest,
source SHA, effective deployment and config identities, verifier identity,
timestamp and limitations. Remeasure when a scoped deployment, TLS client,
provider route or key policy changes. Unknown deploy/config bindings prevent
the observations above from qualifying as machine-passed evidence. Use the
existing [JOV-5930 registry contract](https://linear.app/jovie/issue/JOV-5930/universal-certification-registry-one-typed-object-evidence-authority)
and [certification evidence intake](../../apps/web/app/api/internal/ovie/certification-evidence/route.ts)
once a registered PQC subject and an authorized evidence producer can bind
that scope. The intake requires a registered subject and verifies source
identity. Registry ingestion remains pending for this slice.

- JOV-16462 continues with effective endpoint expansion, supported clients and
  runtime probes, Summer fleet reconciliation, and ingestion of eligible
  evidence after deployment and verifier binding.
- JOV-6275 supplies effective Neon deployment and recovery identity.
- JOV-16463 and JOV-16465 consume aggregate format and key-lifecycle evidence.
- JOV-16464 consumes measured transport gaps and compatibility evidence.
- JOV-16466 extends this inventory with [signer and verifier lifecycle decisions](PQC_AUTHENTICATION_SIGNATURE_MIGRATION.md).

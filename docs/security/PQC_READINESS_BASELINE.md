# Post-quantum readiness baseline

This is the Jovie web starting inventory for [JOV-16461](https://linear.app/jovie/issue/JOV-16461). Source reviewed on 2026-12-06 at `77fb96a1a4bb3c55c3984479bc755d824104ec45`. Owners below are the repository CODEOWNERS contact and the functional area responsible for collecting evidence. Confidentiality requirements are qualitative pending confirmation of retention and expiry.

## Priority connections

| Scope ID and environment | Boundary and runtime | Sensitive data and confidentiality requirement | Evidence and status | Owner and review condition |
| --- | --- | --- | --- | --- |
| `jovie.web.public-edge` (production) | Browser and native clients to the public edge at `jov.ie:443` over HTTPS. The probe represents only the Codex Cloud OpenSSL client. | Session and account data. Protect sessions through expiry and personal data through its retention period. | Unavailable from the source-review runner. The fresh TLS 1.3 probe below reached no TLS handshake. Deployed negotiation remains unknown. | @itstimwhite / web infrastructure. Repeat from a supported network and representative browser and native clients on the deployed configuration. |
| `jovie.web.edge-origin` (production) | Public edge to the web origin, where a distinct connection exists. Effective ingress route, termination and origin identity require deployment evidence. | Forwarded requests can contain session and account data. Same confidentiality requirements as the ingress route. | Unknown. The ingress probe does not cross this boundary. | @itstimwhite / web infrastructure. Resolve whether the hop exists, then verify the actual hop or obtain explicitly scoped provider evidence. |
| `jovie.web.neon-wss` (production) | Jovie Node.js to Neon. The canonical app client sets `neonConfig.webSocketConstructor = ws` and uses `@neondatabase/serverless` Pool. The effective endpoint comes from the deployed database configuration. [Connection source](../../apps/web/lib/db/client/connection.ts) | Application queries and results can contain customer, identity and financial data. Protect through data and backup retention. | Source mapped, negotiation unknown. Effective deploy, runtime, endpoint and proxy configuration remain unverified. | @itstimwhite / database. Reuse [JOV-6275](https://linear.app/jovie/issue/JOV-6275) deployment identity. Capture the group from a fresh connection using the deployed driver and runtime against its actual WebSocket endpoint. |
| `jovie.web.neon-internal` (production) | Neon WebSocket termination to the provider's backend. Effective topology and provider-internal configuration require provider evidence. | Same application data and retention requirements as the database connection. | Unknown. A client-side WebSocket handshake covers the provider-facing hop only. | @itstimwhite / database. Reconcile the provider's boundary and attestation with the verified deployment identity. |

One of four listed boundaries had a measurement attempt. Zero have a verified negotiated group. The denominator covers only the priority rows above. Preview and staging, other public hosts, outbound AI, connector, storage and telemetry paths, exports and backups, SSH and administrative access, and Summer remain in [JOV-16462](https://linear.app/jovie/issue/JOV-16462).

[Vercel](https://vercel.com/docs/cdn-security/encryption) and [Cloudflare](https://developers.cloudflare.com/ssl/post-quantum-cryptography/) describe hybrid key agreement capability. Connection evidence needs a negotiated group from a fresh connection with certificate verification. Record key agreement and signature evidence separately.

The 2026-12-06 03:18:08 UTC public-edge attempt used OpenSSL 3.5.7 with SNI and hostname verification, offering the hybrid group first with a classical fallback. The TCP connection was refused. Outcome is limited to that client and vantage point.

```sh
timeout 15 openssl s_client -connect jov.ie:443 -servername jov.ie \
  -verify_hostname jov.ie -verify_return_error -tls1_3 \
  -groups X25519MLKEM768:X25519 -no_ticket -brief </dev/null
```

## Shared application encryption

Source evidence for `jovie.web.pii-encryption` shows Node.js AES-256-GCM with a random IV and a 256-bit key derived with scrypt from `PII_ENCRYPTION_KEY`. Records use `iv:authTag:ciphertext` and carry neither a format version nor a key ID. Production and preview require a configured key. With a key configured, the read path can still pass through legacy or unexpected layouts. The presence and count of such records in deployed environments remain unknown. [Encryption helper](../../apps/web/lib/utils/pii-encryption.ts)

| Consumer | Data using the helper |
| --- | --- |
| [Connector vault](../../apps/web/lib/connectors/token-vault.ts) | OAuth access and refresh tokens |
| [Spotify pre-save callback](../../apps/web/app/api/pre-save/spotify/callback/route.ts), [refresh job](../../apps/web/app/api/cron/process-pre-saves/route.ts) and [Apple Music route](../../apps/web/app/api/pre-save/apple/route.ts) | Spotify access and refresh tokens and Apple Music user token |
| [Tracking settings](../../apps/web/app/api/dashboard/pixels/route.ts) | Meta and TikTok access tokens and Google API secret |
| [Creator profile](../../apps/web/lib/db/schema/profiles.ts) | Bandsintown API key supplied through tour-date settings |
| [iOS device registration](../../apps/web/lib/notifications/ios-push-devices.ts) | Push device token |
| [Waitlist email jobs](../../apps/web/lib/waitlist/email-jobs.ts) | Queued waitlist token |
| [Royalty repository](../../apps/web/lib/finance/royalty-repository.ts) | Financial source evidence |

The owner contact is @itstimwhite / web application security. Protect credentials while usable and financial evidence through its retention period. Before retiring a key, confirm the stored-record and backup restore windows. [JOV-16463](https://linear.app/jovie/issue/JOV-16463) tracks authenticated versioning and rotation. [JOV-16465](https://linear.app/jovie/issue/JOV-16465) tracks aggregate legacy-format assessment and isolated recovery proof.

## Evidence handoff

Prioritize the database hop and key lifecycle because they cover persistent customer and financial data. Start with read-only deployed identity and handshake evidence, followed by aggregate record counts and isolated restore evidence under the applicable access authority. Keep credentials, connection strings, cookies, private keys and payloads out of receipts.

For each deployed observation, attach the scope ID, environment, revision, deployment and redacted configuration identity, client runtime, timestamp, verifier, evidence digest and limitations through the existing [certification](https://linear.app/jovie/issue/JOV-5930) and [release](https://linear.app/jovie/issue/JOV-5937) contracts. [JOV-16467](https://linear.app/jovie/issue/JOV-16467) owns recurring evidence through Summer. Review the inventory when provider, runtime, endpoint, key configuration or deployment routing changes.

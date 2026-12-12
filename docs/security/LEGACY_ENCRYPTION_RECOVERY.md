# Legacy encryption migration and recovery

[JOV-16465](https://linear.app/jovie/issue/JOV-16465) starts with a
[counts-only format assessment helper](../../scripts/security/legacy-pii-format-counts.mjs).
It accepts a bounded batch of values for one protected field and returns counts
for absent, empty, legacy ciphertext candidates and plaintext or unrecognized
formats. Its total must equal the sum of those buckets. A legacy-shaped value
still needs authentication. An unrecognized value could be plaintext, malformed
ciphertext or an unsupported envelope. Future versioned envelopes need their
own bucket using the JOV-16463 parser before this helper can assess mixed-version
data.

## Source scope

The [shared encryption helper](../../apps/web/lib/utils/pii-encryption.ts)
identifies these candidate assessment surfaces. Confirm the deployed field
allowlist and owner joins against JOV-16462 before scanning.

| Protected surface | Callers and ownership context to verify |
| --- | --- |
| Connector access and refresh tokens | [Token vault](../../apps/web/lib/connectors/token-vault.ts). Bind each field to its connector account and user, with provider in the account identity. |
| Pre-save Spotify access and refresh tokens and Apple Music user tokens | [Pre-save processor](../../apps/web/app/api/cron/process-pre-saves/route.ts) and callback writers. Bind to the token row, provider and release. Verify the ownership rule for nullable users. |
| Pixel forwarding credentials | [Pixel settings writer](../../apps/web/app/api/dashboard/pixels/route.ts), test events and forwarding. Bind to creator profile and credential field. |
| Bandsintown API key | Tour-date settings and sync. Bind to creator profile and field. |
| iOS push device token | [Device registration](../../apps/web/lib/notifications/ios-push-devices.ts) and push delivery. Bind to the registration and its owner. |
| Royalty source evidence | [Royalty repository](../../apps/web/lib/finance/royalty-repository.ts). Bind to the evidence record and its owning user. |
| Waitlist invite token | [Waitlist email jobs](../../apps/web/lib/waitlist/email-jobs.ts). Scope `ingestionJobs.payload.encryptedInviteToken` to approval-invite jobs and bind to job and invite context. |
| Audience click IP | [Audience click writer](../../apps/web/app/api/audience/click/route.ts). Bind `clickEvents.ipAddress` to the event and creator profile. Confirm IP retention before approval. |

Limit assessment and writes to explicit fields. Public display fields, searchable
columns, lookup hashes and generic job payloads require separate coverage decisions.

## Assessment and migration

1. Obtain a time-bounded read-only role for the approved environment and
   snapshot. Use stable keyset pages and one bounded batch per field. Aggregate
   in the scanner process. Record per-field coverage, snapshot window,
   denominators, format counts and authentication outcome counts. Keep
   unavailable fields and historical sources marked unknown. Persist no values,
   row or tenant identifiers, exception details or key material in receipts.
2. Complete JOV-16463 and deploy compatible readers before enabling any versioned
   writes. Bind the authenticated context to the approved immutable record,
   owner and field identifiers. Resolve the active and historical key references
   through the JOV-7616 secret owner. Verify both token refresh paths with
   isolated providers or stubs, including a response with no replacement
   refresh token and a race with the backfill.
3. Process a stable high-water range in capped batches with a durable checkpoint.
   Re-read and authenticate each legacy candidate using the legacy key. Require
   field-specific evidence before treating any remaining format as plaintext.
   Skip authenticated target envelopes. Update only if row identity, ownership,
   observed version and source values still match. For paired tokens or JSON
   payloads, protect the full unit of concurrent change using its row version
   or full prior values. Commit updates and the checkpoint together. Keep any
   retry state under database access controls and keep identifiers out of the
   counts-only receipt.
4. Reconcile scanned values with already current, migrated, absent, empty,
   unresolved and concurrent-change counts. Rescan conflicts after the active
   writers use the target format. Stop on missing keys, authentication or owner
   mismatches, unexplained count drift or degraded refresh behavior. Pause by
   disabling the runner and retain the mixed-version application and both key
   references. After versioned rows exist, the rollback application must retain
   versioned reads. Avoid restoring stale token rows over newer refreshes.
   Remove the plaintext fallback only after the coverage and recovery receipts
   pass.

## Recovery evidence and outstanding authority

Production field counts, retained backup and export counts, key access and
retention dates are unknown in this secret-free environment. Tim White owns
JOV-16465 and coordinates the approved scan role with the JOV-16462 data owners,
isolated restore access with the JOV-6275 recovery owner, and access to named
historical and active key references with the JOV-7616 secrets owner.

Use approved isolated pre- and post-migration restores with outbound side effects
disabled. Reuse the JOV-6275 deployment and recovery evidence. For each restore,
record the approved snapshot reference, schema and application revision, service
identity, access-control checks, key availability by non-secret reference,
counts reconciliation and representative decryption and application results.
Exercise token refresh with synthetic credentials and isolated provider stubs.

Record approved expiry for each retained backup or export cohort, including
copies that preserve plaintext or legacy encryption. Live rewrites leave those
copies as they were captured. Keep historical keys available to authorized
recovery until migration and restore coverage are verified and the dependent
copies expire or receive an approved disposition.

Ship now. Validate legacy format counting against synthetic values. Re-evaluate
when JOV-16462 and JOV-16463 provide the deployed field and envelope contracts.
Then implement the bounded storage adapter and backfill, certify mixed-version
refresh and restore, and attach authorized counts and recovery receipts to
JOV-16465.

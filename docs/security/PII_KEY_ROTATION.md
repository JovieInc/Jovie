# PII record encryption and key rotation

JOV-16463 adds authenticated record versioning. JOV-16462 owns the deployed
inventory. JOV-16465 owns the production backfill and restore evidence.

## Formats and callers

- Legacy v0 uses base64 `iv:tag:ciphertext`, a 16-byte IV, a 16-byte GCM tag,
  and a 32-byte key derived from `PII_ENCRYPTION_KEY` with scrypt salt
  `jovie-pii-salt`, N=131072, r=8, p=1. It has no authenticated context.
- V1 uses `~pii:v1:aes-256-gcm:<key-id>:<nonce>:<tag>:<ciphertext>`. Binary
  components use canonical padded base64. The nonce is 12 random bytes and
  the tag is 16 bytes. A UTF-8 JSON array authenticates the prefix, version,
  algorithm, key ID and caller context tuple, or null when omitted.
- Connector access and refresh tokens use the stable, globally unique
  connector account ID as their account boundary and distinct field names.
  The vault still accepts v0 and keeps the stored refresh token when a provider
  refresh response omits its replacement.
- Other consumers include waitlist verification and winback, audience IP and
  tracking forwarding, ad pixel tokens, Spotify/Apple pre-saves, tour dates,
  royalty imports, and iOS push devices. They can read v1 with the shared
  default context. Before migrating those records, JOV-16462 and JOV-16465 must
  confirm persisted field scope and stable context on both sides of each path.
  The legacy plaintext read path remains available for historical values
  outside the recognized encrypted formats.

## Activation and rollback

1. Through the existing secrets-source and approval process in JOV-7616,
   prepare `PII_ENCRYPTION_KEYRING` as a server-only JSON object mapping opaque
   key IDs to independent random 32-byte keys encoded as padded base64. Never
   reuse an ID for different key material. Preserve `PII_ENCRYPTION_KEY` for
   v0. Store values in the approved secret source and use only key IDs or
   secret version references in rollout evidence. Provision separate key
   material per environment. Rotate before a key reaches 2^32 encryptions
   across all writers using it, including retries and re-encryption.
2. Deploy compatible readers to every environment and worker that reads these
   records. With `PII_ENCRYPTION_ACTIVE_KEY_ID` unset, writers still emit v0.
   Readers can use any matching ID explicitly present in the ring.
3. Stage with synthetic connector accounts. Activate the new ID, load v0 and
   v1 records, refresh a token with and without a replacement refresh token,
   and verify reads under mixed keys. Activate the ID for live writers only
   through the existing release and secret-change authority.
4. For rollback, select the previous active ID while retaining both keys and
   the compatible reader. Rolling back to v0 writing means clearing the
   selector while keeping the v0 key and v1 readers. A pre-v1 build cannot
   read v1 records.

## Bounded re-encryption and retirement

Use the inventory-approved field list. Scan by stable primary key in bounded
batches (at most 100 rows per transaction to start). For each field, authenticate
and re-encrypt with `reencryptPII` using the same context as the application.
An already current ciphertext is authenticated and returned unchanged.
Plaintext and authentication errors require inventory reconciliation.

Commit only when the row identity and original ciphertext still match. For
connector tokens, compare both selected token columns when writing them
together and preserve expiration and refresh state. A failed comparison is a
concurrent update. Re-read and retry in reconciliation. Persist the last
committed cursor per table and a redacted retry record for failures. A crash
between writing and checkpointing can safely replay the batch. Pin the active
target ID for the run. Stop if it changes, required keys are missing, or
authentication fails. Resume after diagnosing the failure.

Record scanned, current, rewritten, conflicted, failed and remaining counts by
field and key ID. Verify that all writers have converged, retry conflicts,
perform a fresh reconciliation scan and verify token load and refresh. Keep
retained keys until all supported backups, exports, snapshots and point-in-time
restore windows that depend on them have aged out or have separately verified
recovery coverage. Exercise representative isolated restores before retirement.
Record outcome, backup window, key references and approval. Exclude plaintext,
ciphertext, token values and key material from diagnostics and receipts.

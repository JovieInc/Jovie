# turbo-cache

Turborepo Remote Cache (API v8) as a Cloudflare Worker backed by R2, paid from
Cloudflare startup credits (Workers and R2 are covered). Live at
`jovie-turbo-cache.<account>.workers.dev`, which is the `CF_TURBO_CACHE_URL` secret.

## Who may write

| Caller | Token | Signing key | Mode |
|---|---|---|---|
| `push` to main, `workflow_dispatch` of main | `CF_TURBO_CACHE_RW_TOKEN` | yes | read + write, signed |
| `merge_group`, `pull_request`, dispatches of other refs | `CF_TURBO_CACHE_RO_TOKEN` | no | read only, unverified |
| Local agents and Gem (`scripts/turbo-local.mjs`) | `CF_TURBO_CACHE_RO_TOKEN` | yes (Doppler) | read only |
| Fork PRs | none (GitHub withholds secrets) | no | local only |

The Worker enforces the roles. A PUT with the RO token returns 403, whatever
`TURBO_CACHE` the client asks for, so PR code that reads the token still cannot
write. Trusted writers HMAC-sign every artifact with `CF_TURBO_SIGNATURE_KEY`.

Trust boundary (JOV-17604): merge-group heads, pull requests and non-main
dispatches run candidate code, so they never receive the write token or the
signing key. The signature is HMAC, so any job that can verify can also forge;
candidates therefore read without verifying, and read integrity rests on the
Worker refusing writes from the RO token. Only post-merge `main` runs write and
sign, and `setup-node-pnpm` fails any untrusted run that is handed the rw role
or the key. `scripts/lib/__tests__/candidate-credential-isolation.contract.test.mjs`
holds this boundary. Queue rebuilds still hit artifacts main published, but no
longer hit artifacts an earlier queue attempt produced.

## Why our own Worker and not an upstream server

The upstream options were checked on 2026-10-29:

- [AdiRishi/turborepo-remote-cache-cloudflare](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare):
  Workers + R2, MIT, active. It has one `TURBO_TOKEN` and no read-only role, so
  any token that can read can also write. Meeting "PRs never write" would need a
  second gateway Worker in front of it. v5.0.0 (2026-10-27) is a fresh Nitro
  rewrite, too new to pin. The last stable tag is v4.0.0, commit `89a270b`
  (2026-01-19).
- [ducktors/turborepo-remote-cache](https://github.com/ducktors/turborepo-remote-cache):
  Node, MIT, has an S3/R2 backend. It needs a host and an R2 S3 API key, and it
  has one token too.

`src/index.ts` is ~200 lines with no dependencies. It does role auth with
constant-time comparison, validates the hash, caps request size, and records
metrics. That is a smaller surface than upstream plus a gateway.
**Re-evaluate when:** upstream ships scoped (read-only) tokens.
**Then:** move to its pinned release and delete this Worker.

## Limits

- **Request body.** Cloudflare caps a Worker request body at 100 MB on Free/Pro
  zones. The `@jovie/web` build artifact is about 260 MB (local
  `.turbo/cache` sample), so the web build cannot be stored here. The merge-group
  combined build stays `local:r`. Typecheck, lint and unit-test artifacts are
  small and do fit. Uploading the web build would need direct R2 S3 multipart
  uploads, which needs an R2 API token (a new credential).
- **Artifact cap.** `MAX_ARTIFACT_BYTES` defaults to 512 MiB. The edge limit
  above applies first.
- **Expiry.** The R2 lifecycle deletes objects after 14 days.

## Measurement

- Live readout and alerts (JOV-17651): `scripts/lanes/build_cache_metric.py`,
  refreshed hourly by the throughput sentinel and published in the doctor's
  status as `sentinel.buildCaches`. It reports the Turbo R2 hit rate of Source
  Validation jobs, the Build + Layout Turbopack restore (exact hour, newest
  warmer entry, build seconds), and a shadow "web output would hit" rate, and
  it alerts when a rate sits at zero for 24 h or a job selects R2 but logs
  "Remote caching disabled". Print it anywhere with
  `python3 scripts/lanes/build_cache_metric.py --state <dir> --refresh`.
- Web build output reuse was measured on 2026-12-19: 0 of 20 merge-group
  builds matched a hash the warmer had built before them, because main only
  compiles a tree after the queue has built it. Even with the request-body
  limit lifted, writing main's web output here would not pay.
- The CI timing collector (`scripts/lib/ci-timing-collector.mjs`) can write
  `turbo_cache` rows, but it has no scheduled caller yet (JOV-8933), so no rows
  exist.
- For ad hoc numbers: `node scripts/turbo-cache-hit-rate.mjs <runId>...`.
- The Worker writes hit/miss/put counts to Analytics Engine dataset
  `jovie_turbo_cache`.

## Test and deploy

Test: `node --experimental-strip-types --test infra/turbo-cache/src/index.test.mjs`

Deploy only from merged `main`: `cd infra/turbo-cache && wrangler deploy`. No
workflow deploys this yet. A CI deploy job needs a Cloudflare API token scoped to
Workers Scripts:Edit and Workers R2 Storage:Edit on this account, and that token
is not provisioned.

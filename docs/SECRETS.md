# Secrets: native stores, not Doppler

> Issue: [JOV-16777](https://linear.app/jovie/issue/JOV-16777). Date: 2026-12-06.
> Founder ask (Tim, 2026-12-06): "use cloudflare cli and vercel nad github cli
> to set. doppler is maxed out. and lets find an alternative to doppler too".
> Supersedes the "keep Doppler as source of truth" direction in JOV-7616 and the
> self-hosted Infisical plan in JOV-4133.
> GBrain context: `ops/incidents/doppler-prd-values-in-transcript-2026-10-29` (a Doppler delete printed
> prd values into an agent transcript, which is why every store here is write-only for agents) and
> `research/q-e768677f7f57cd2a296e` (Doppler plan limits, researched 2026-10-20).

**Ship now:** every secret lives in the native store of the platform that runs
it, written once per store with `pnpm secret:set` and never read back. No new
Doppler calls land (shrink-only ratchet). No new vendor, no new spend.
**Re-evaluate when:** a second person needs secret access, a secret must stay
in sync across more than three stores with automated rotation, or any native
store reaches 90% of its cap.
**Then:** compare Infisical Pro and Doppler Team on that day's prices and bring
the one choice with its cost to Tim (new spend is his call).

## Why Doppler is "maxed out"

`jovie-web/prd` holds 100 names (inventory `ops/registry/inventory.gen.json`),
and Doppler syncs that whole config into the GitHub environment
`Production – jovie`. GitHub allows 100 secrets per environment, so Doppler
refuses any new prd secret: "Your config may not contain more than 100 secrets
(3 reserved for Doppler)" (JOV-7237 receipt). The jobs bound to that
environment read only the 9 names in `.github/production-environment-secrets.json`.
The plan itself also caps us: 5 config syncs, 4 environments, 3-day audit log
on Developer ([Doppler pricing](https://doppler.com/pricing),
[platform limits](https://docs.doppler.com/docs/platform-limits)).

## Where each secret lives

| Runs on | Store | Written with | Read by |
|---|---|---|---|
| Vercel build and runtime | Vercel project env (Production, Preview: type Secret, write-only) | `vercel env add` | the deployment only |
| GitHub Actions | GitHub environment secrets (`Production – jovie`, `Staging – jovie`, `Preview – jovie`), repo secrets for bootstrap tokens | `gh secret set` | jobs bound to that environment |
| Cloudflare Workers | Worker secrets | `wrangler secret put` | that Worker only |
| Local and agent dev | Vercel Development env (type Config, readable; dev and test values only) | `vercel env add` | `vercel env run -- <cmd>` |

The secret names a surface needs are declared in the repo (for production CI:
`.github/production-environment-secrets.json`); values never are.
`scripts/credentials-inventory-collect.mjs` already reads names, never values,
from Vercel and GitHub for drift checks.

## Setting a secret

```
pbpaste | pnpm secret:set R2_ACCESS_KEY_ID --to vercel:production --to vercel:preview --to "gh:JovieInc/Jovie@Production – jovie"
```

Targets: `vercel:<env>` (or `vercel:<project-id>:<env>`), `gh:<owner/repo>`,
`gh:<owner/repo>@<environment>`, `gh-org:<org>`, `cf:<worker>[@<env>]`. The value
is read once from stdin (or a hidden prompt on a terminal), handed to each CLI
on stdin, and scrubbed from any CLI output. Each target prints `ok` or `FAIL`
with the exact retry line; any failure exits non-zero. GitHub writes go through
the shared client (`packages/api-client`).

Rotation is "set the new value everywhere it is listed, then revoke the old one
at the provider". A store that needs a value we no longer hold gets a freshly
issued credential from the provider, never a copy read out of another store.

## Why not the alternatives

| Option | Cost for us | Why not now |
|---|---|---|
| Native stores (chosen) | $0 | Values are write-only in prod stores, so agents cannot read production secrets at all (today any Doppler prd token can). Audit trails: Vercel Activity Log, GitHub org audit log, Cloudflare audit logs, all longer than Doppler Developer's 3 days. One fewer provider in the deploy path. |
| Doppler Team | $21/user/month | Fixes the plan caps, not the GitHub 100-cap sync design or readable prd values. |
| Infisical Cloud Free | $0 | 5 identities including machine identities, 3 environments, no audit retention ([pricing](https://infisical.com/pricing)): the same cliff a few months out. Pro is $20 per identity per month. |
| Infisical self-hosted | $0 licence | We would run a vault (Postgres, Redis, uptime, backups) with no moat; FLEET says not to build systems we own when a maintained one exists. Was planned on the Mac, which work is moving off. |
| Cloudflare Secrets Store | in plan | 100 secrets per account in beta, bindable by Workers and AI Gateway only ([docs](https://developers.cloudflare.com/secrets-store/manage-secrets/)). Good for Workers later; not a general store. |
| SOPS + age in a private repo | $0 | Anyone who can decrypt sees every value, agents included, and key handoff is manual. |
| 1Password or Bitwarden Secrets Manager | varies | Mixes personal vaults with company secrets, or free tiers (Bitwarden: 2 users, 3 machine accounts) that cap like Doppler. |

## Migration slices

1. **Shipped with this record:** `pnpm secret:set`, the Doppler ratchet
   (`scripts/invariants/doppler-ratchet.mjs`, baseline 201 calls in 79 files,
   run by `pnpm invariants:check`), rules updated so new secrets go native.
2. **CI paydown:** move each `doppler run --only-secrets=...` call to the
   GitHub environment secrets of its job; lower the ratchet with `--write`.
3. **Dev paydown:** `doppler run --project jovie-web --config dev --` becomes
   `vercel env run --`, with dev values copied into the Vercel Development env
   as Config.
4. **Doppler off:** when the ratchet reads 0, remove the Doppler syncs and
   tokens and cancel the plan (Tim's billing call).

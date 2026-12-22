# Money-path environment configuration

[JOV-17073](https://linear.app/jovie/issue/JOV-17073) defines the audit. [JOV-16777](https://linear.app/jovie/issue/JOV-16777) assigns each platform's native store ownership of configuration for its consumers. The inventory describes the intended bindings. Live store membership and runtime identity need separate evidence.

## Names and owners

| Consumer                                 | Configuration names                                                                                                                                                                                                                                                                                               | Source of truth                                                      | Environment binding                                                                                                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout                                 | `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY`                                                                                                                                                                                                           | Jovie Vercel project                                                 | Production uses live Stripe. Staging and Preview use test Stripe. Local and agent development use Vercel Development Config.                                           |
| Billing webhooks and entitlement mapping | `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_FOUNDING_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_ANNUAL`, `STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_GROWTH_MONTHLY`, `STRIPE_PRICE_GROWTH_YEARLY`, `STRIPE_PRICE_MAX_MONTHLY`, `STRIPE_PRICE_MAX_YEARLY`, `STRIPE_PRICE_YOUTUBE_THUMBNAILS_FOUNDER_MONTHLY` | Jovie Vercel project                                                 | Signing secret belongs to the enabled endpoint in each environment. Price mappings depend on offers and historical subscriptions served in that Stripe account.        |
| Connect, tips and merch webhooks         | `STRIPE_CONNECT_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET_TIPS`, `STRIPE_WEBHOOK_SECRET_MERCH`                                                                                                                                                                                                                      | Jovie Vercel project                                                 | Each enabled endpoint has its own signing secret, scoped to its Stripe account and mode.                                                                               |
| Better Auth                              | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL`                                                                                                                                                                                                                     | Jovie Vercel project                                                 | Production and staging resolve to their own origins. Preview and Development follow the repository's auth origin policy.                                               |
| Web database                             | `DATABASE_URL`, `PROD_DATABASE_HOST`, `PROD_DATABASE_HOSTS`                                                                                                                                                                                                                                                       | Jovie Vercel project for injected config, Neon for database identity | Staging and Preview require an isolated database target and at least one production reference for comparison. Local and agent development use the Development binding. |
| Stripe checkout and webhook tests        | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY`                                                                                                                                                                                                                        | GitHub Actions, `Preview – jovie`                                    | Test mode only for the checkout and webhook probes. A job can supply a generated or fixed test price instead of reading the price from the store.                      |
| Database setup and test jobs             | `NEON_API_KEY`, `DATABASE_URL_MAIN`, `DATABASE_URL`                                                                                                                                                                                                                                                               | GitHub Actions secrets for workflow inputs, Neon for branch identity | Neon provisioning can generate `DATABASE_URL` for the job. Audit each use of `DATABASE_URL_MAIN` to distinguish credential input from the actual test destination.     |

Source references are the [server schema](../../apps/web/lib/env-server-schema.ts), [Stripe startup validation](../../apps/web/lib/stripe/startup-validation.ts), [Stripe test contract](../../apps/web/lib/stripe/test-price-contract.ts), [auth URL policy](../../apps/web/lib/auth/url-origin-policy.ts), [database host guard](../../apps/web/lib/startup/db-host-guard.ts), and [CI workflow](../../.github/workflows/ci.yml). Staging shares a Vercel project with production. The database guard uses the deployment marker and application URL alongside Vercel's environment, so a check must use the effective deployment configuration.

## Correctness checks

The repository still references `E2E_CLERK_ADMIN_PASSWORD`,
`E2E_CLERK_ADMIN_USERNAME`, `E2E_CLERK_USER_ID`, `E2E_CLERK_USER_PASSWORD`, and
`E2E_CLERK_USER_USERNAME` in workflow files. Those references establish source
drift and leave live store membership unverified. The Stripe key is injected by
the [staging signer sync](../../.github/workflows/sync-staging-canary-signer.yml),
[golden path](../../.github/workflows/golden-path.yml),
[checkout dogfood](../../.github/workflows/claim-checkout-dogfood.yml),
[production release](../../.github/workflows/production-release.yml), and
[staging checkout certification](../../.github/workflows/staging-checkout-certification.yml). In production
release, the key is scoped to a Preview job. Mode checks should follow the
consuming job's environment.

| Signal                                                   | Evidence needed for a pass                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Store names match repository intent                      | Compare required and allowed names against metadata for the exact project, environment, and branch scope. Fail for missing required names, unexpected names within the managed scope, or retired names such as `E2E_CLERK_*`. Store access errors and incomplete listings are failed checks. Derive GitHub scope from actual workflow consumers and environment bindings before proposing removals. |
| Stripe checkout and webhook config match the environment | Require the expected Stripe mode before running each job that consumes a Stripe key. Check that the configured active price belongs to the expected account and mode. Use a signed test delivery or provider metadata to verify the webhook binding. Key format alone provides no evidence of account or webhook identity.                                                                          |
| Better Auth and DB target the expected environment       | Apply the auth origin policy to the resolved URLs. Use the deployed database identity for isolation checks. The database guard detects a configured production-host match, but logs a warning when the production reference is missing. A drift check must fail for that unchecked case and verify the expected Neon branch for jobs that provision one.                                            |
| Auth coverage actually runs                              | Replace the retired Clerk readiness gates with Better Auth setup and assertions. A lane advertised as authenticated E2E must fail when setup is missing or the intended cases do not execute.                                                                                                                                                                                                       |

Vercel and GitHub can report configured names without returning credential values. Use a check inside the intended runtime or job for assertions that require effective values. Report the scope, names, and verdict only. Compare environment identity using provider evidence where possible and keep raw credentials and connection strings out of receipts.

## Secret-store dependencies and failure impact

```mermaid
flowchart LR
  GH[GitHub Actions secrets] --> CI[CI and release jobs]
  CI --> V[Jovie Vercel deployment]
  D[Doppler legacy scopes] --> CI
  V --> Web[Checkout, billing webhooks and Better Auth]
  Web --> Stripe[Stripe account and webhook endpoints]
  Web --> Neon[Neon database]
  CI --> Neon
  CF[Cloudflare Worker secrets] --> Hub[Mesh hub]
  Keychain[Mac Keychain] --> Mesh[Mesh clients]
  Box[Shared box token copies] --> Mesh
  D --> Mesh
  Mesh --> Hub
  Summer[Summer Vercel config] --> Hub
  Hosts[Gem and Symphony hosts] --> CI
```

| Rank | Dependency                                    | Failure and evidence to collect                                                                                                                                                                                                                                                                          |
| ---- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Jovie Vercel project and deployment bindings  | A bad binding can affect checkout, webhook delivery and sign-in together. Check availability, environment targeting and startup results. Verify Spend Guard access separately.                                                                                                                           |
| 2    | Neon database and branch bindings             | A bad route can break paid and auth flows or put production data at risk from a non-production job. JOV-9959 records an earlier staging misroute. Establish branch identity for staging and CI.                                                                                                          |
| 3    | Stripe account, price and endpoint bindings   | Checkout can stop or webhooks can reject events while the rest of the app looks healthy. Verify the account and mode in execution scope and confirm a signed test delivery.                                                                                                                              |
| 4    | GitHub Actions and residual Doppler consumers | Secret capacity or legacy sync failure can block releases while the deployed app still serves traffic. Inventory repository and environment scopes against actual consumers. Confirm residual Doppler edges before retirement.                                                                           |
| 5    | Mesh and host credential stores               | Cloudflare Worker secrets back hub admin, and keychains and the shared box hold client copies per the issue audit. Confirm Gem and Symphony host bindings, Summer registry alignment, and the hub's admin control before proposing a change. Summer registry contents and host inventory are unverified. |

**Ship now** the names-only inventory and dependency review. **Re-evaluate when** authorized read-only metadata and in-runtime identity checks can produce a verdict for each binding. **Then** compare the number of unchecked bindings against this inventory and wire the drift checks into the relevant lanes. Prepare credential changes for Tim's review with the affected scopes, consumers, verification and rollback.

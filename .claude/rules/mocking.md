---
paths: ["**/*.test.*", "**/*.spec.*", "**/tests/**", "**/test_*.py", "**/vitest.config.*", "**/playwright.config.*", ".github/workflows/**", ".github/actions/**", ".github/scripts/**"]
---

# Mock external calls by default

Write each PR and merge-queue test with a replaced transport. Inject `fetch` or
use the existing provider client seam; return recorded responses from
`tests/fixtures/<provider>/` in the owning workspace. Use reserved `.test` hosts
(for example `https://spotify.test`) and dummy keys in fixtures and assertions.
Assert the requested operation and the resulting behavior, including failure
responses. Restore transport stubs after each test.

For Vitest, pass a `vi.fn()` transport or stub the provider module/global fetch
before calling the subject. For Playwright, install `page.route` or the shared
fixture's routes before navigation. Cover server-side provider calls at their
server transport seam as well. For SDKs, inject the SDK HTTP transport or stub
the provider client method used by the subject.

## Tiers

| Tier | Test boundary | Provider access |
| --- | --- | --- |
| T0 unit | All external calls mocked | Runtime network deny |
| T1 integration | Emulators and recorded fixtures | stripe-mock or SDK transport stub; ephemeral Neon branch; local Better Auth + test-auth bypass; Turnstile test keys; Resend test addresses |
| T2 live-contract | Small, explicit real-provider contracts | Real provider secrets scoped here; capped daily Gem-clock dispatch or post-deploy |

Use stripe-mock or an SDK transport stub for Stripe in PR/merge-queue lanes and
locally signed webhook payloads for webhook tests. Use Stripe test mode only
(`sk_test_` / `rk_test_`) for real Stripe test calls and the test card
`4242 4242 4242 4242` for card flows. Connect database integration tests to their
ephemeral Neon branch. Use local Better Auth with `E2E_USE_TEST_AUTH_BYPASS=1`
and `/api/dev/test-auth/enter` for test identities.

## Explicit live contracts

Put real-provider test calls exclusively in `*.live.spec.ts` / `*.live.test.ts`,
run by .github/workflows/live-contract.yml (lands with JOV-17060). Keep these
files excluded from PR and merge-queue selectors. Use the `live-contract`
GitHub environment and Gem clock `repository_dispatch` type
`clock_live_contract` for daily runs, or the explicit post-deploy trigger.

Register each live provider/host/secret in
config/test-network-allowlist.json (lands with JOV-17063) before use. Schema:
`jovie.test-network-allowlist/v1`, with `providers[]` rows containing `id`,
`hosts[]`, `tier` (`T0` / `T1` / `T2`), `secrets[]`, `liveIn`
(`never` / `live-contract` / `postdeploy` / `schedule`), `cap` (calls/day or
`null`), `owner`, and `reason`. Name an accountable owner and an explicit cap
for every live row. Keep fixtures as the PR/merge-queue path while sibling
enforcement lands.

## Provider allowlist policy

This table is the seed policy; the JSON registry owns concrete hosts, secrets,
owners and caps once JOV-17063 lands.

| Provider | PR / merge-queue | Explicit live boundary |
| --- | --- | --- |
| Stripe | T1 stripe-mock or SDK transport stub | Test mode only; `sk_test_` / `rk_test_` |
| Better Auth | In-process T1 + test-auth bypass | Local test identities |
| Neon | Ephemeral branch | Test-branch connection only; keep `DATABASE_URL_MAIN` outside test jobs |
| Spotify / Apple Music / YouTube / Deezer / Tidal | Recorded fixtures | Spotify read-only T2 daily |
| MusicFetch | Recorded fixtures | T2 daily, one handle, capped |
| Instagram / X / social | Mocks | `liveIn: never` |
| Resend / email | Mocks / test addresses | `liveIn: never`; test delivery sinks |
| OpenAI / Anthropic / AI Gateway | Dummy keys + mocked responses | T2 live evals via `JOVIE_RUN_LIVE_*` |
| Sentry / Statsig / Upstash | Mocks / in-memory limiter | `liveIn: never` |
| Cloudflare Turnstile | Test keys | Test keys |
| Vercel / Linear / GitHub | Mocks | `liveIn: never` from tests |
| Production probes (`jov.ie`) | Local fixtures | Post-deploy / schedule, capped |

## Enforcement

Enforced by the following checks; pending sibling changes are explicitly marked:

- Static network rule: `scripts/hermetic-ci-guard.mjs` (`network`); provider-host
  and SDK detection extension (lands with JOV-17063).
- Vitest / Playwright runtime network deny in the test setup and runner seams:
  `apps/web/tests/setup.ts`, `apps/web/tests/setup-optimized.ts`, and
  `apps/web/playwright.config.ts` (lands with JOV-17063).
- Secret-scope guard for workflow test jobs against
  config/test-network-allowlist.json (lands with JOV-17063; initially advisory).
- Stripe test-key check for jobs injecting Stripe secrets (lands with JOV-17061).
  The sibling PR owns its composite-action and static-guard paths.

Follow [hermetic-ci](hermetic-ci.md) for the existing ratchets and
[testing](testing.md) for test discovery and coverage.

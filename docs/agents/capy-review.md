# Capy code review credits

Tim's standing rule (2026-12-18, JOV-17327): use the included Capy review credits where a review is useful, with no top-up and no overage.

## When a review runs

Event-driven only: when a PR opens or is marked ready, never on a timer and not on every push. `scripts/capy-review-gate.mjs` decides, using the existing CI risk classifier (`.github/ci-harness/manifest.json` `riskRules`, `classifyCiRisk`) so the review class never drifts from the CI risk class.

Review (class `high` from the classifier, plus two additions):

- billing, entitlements, Stripe, merch (`billing-money`)
- auth, sessions, OAuth, signup, claim (`auth-identity`)
- DB schema and migrations (`db-migrations`)
- middleware, infra, CI, merge-queue and Vercel config, env and package config (`proxy-middleware`, `ci-workflows`, `env-config`)
- security headers (`next.config`, `proxy.ts`, middleware, CSP files)
- large diffs: 300 or more changed lines, 12 or more files, or 3 or more workspace roots (`large-diff`)

Skip: docs-only, copy-only, generated files, lockfile-only, test-only and snapshot-only, dependency-bot bumps, and any PR with no review-class signal. Skippable files are dropped before classification, so a docs change under `canon/` or a lockfile bump does not count as CI or env risk.

Effort and cost: billing, auth and migration changes review at High (10 credits); everything else at Medium (5).

## Credits

Capy exposes no agent-readable review-credit balance. The usage API needs an API key, which agents must not create. The balance is a ledger: `capy-review-credits.json` in the project Drive, seeded from Tim's read of Billing, refreshed by Tim from Settings → Org → Usage. Each review subtracts its cost.

At 0 (or below the cost), do not request `@capy review` and do not post a credit skip note on the PR. Agents and the machine GitHub identity must never waive the cross-family gate via a skip comment; the PR stays held until credits reset or Tim triggers a real Capy review. Never enable auto-reload, add balance or switch on "Continue on paid credits": past the allowance, reviews bill Capy credits.

## Not a gate

A Capy review is advisory for findings. It never replaces, weakens or satisfies a required check (`PR Ready`, `Migration Guard`, `Fork PR Gate`, `PR Size Guard`). Credit exhaustion does not waive cross-family admission.

## Setup

`jovieinc/jovie` automatic review stays Off in Settings → Review. Reviews start from an `@capy review` comment, so nothing runs unless this gate says so.

# Capy code review credits

Tim's standing rule (2026-12-18, JOV-17327): use the included Capy review credits where a review is useful, with no top-up and no overage.

Lane admission (JOV-18672) is `(builder_family, risk_tier)`, not hard-block-all:

- **High-risk paths** (`auth-identity`, `billing-money`, `db-migrations`, security/middleware, merge-queue admission, production-controller): High Capy findings block every PR. Missing Capy on those paths fail-closed.
- **Grok-built PRs on other paths:** one Capy review, REVIEW_BAR two-round cap. After round two, remaining non-High notes go to one Linear follow-up; green CI may enroll.
- **Other agent PRs on other paths:** Capy is advisory. Do not hold enroll for Medium notes, missing model names on clean reviews, or 0 credits.
- Clean `capy-ai` “Capy found no issues” reviews admit without a model line. Named Grok models and `chatgpt-codex-connector` never admit.

## When a review runs

Event-driven only: when a PR opens or is marked ready, never on a timer and not on every push. `scripts/capy-review-gate.mjs` decides, using the existing CI risk classifier (`.github/ci-harness/manifest.json` `riskRules`, `classifyCiRisk`) so the review class never drifts from the CI risk class.

Only a connected human (Tim / `itstimwhite`) can start Capy. Comment `@capy review` as that identity. `cursor[bot]`, `capy-ai`, and other bots mentioning `@capy review` do **not** start a review and must not be treated as in-flight.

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

At 0 (or below the cost), do not request `@capy review` and do not post a credit skip note on the PR. Never enable auto-reload, add balance or switch on "Continue on paid credits".

0 credits must not silently stall the queue:

- Non-high-risk PRs enroll without Capy (`stall: false` from the gate).
- High-risk PRs stay held until credits reset or Tim triggers a real Capy review. That hold is explicit (`holdEnroll: true`), not an in-flight wait on a bot comment.

Agents and the machine GitHub identity must never waive High-path admission via a skip comment.

## Not a gate

A Capy review is advisory for findings except High on the paths above. It never replaces, weakens or satisfies a required check (`PR Ready`, `Migration Guard`, `Fork PR Gate`, `PR Size Guard`). Credit exhaustion does not waive High-path admission.

Parked drafts (`<!-- jovie-auto-ready: park -->`) and GitHub drafts are enroll skips, not Capy timeouts. Do not wait on Capy for a parked PR.

## Setup

`jovieinc/jovie` automatic review stays Off in Settings → Review. Reviews start from an `@capy review` comment by a connected human, so nothing runs unless this gate says so.

Live Capy web UI settings (model routing, ChatGPT subscription, GitHub auto-review) are not in git. Route Capy reviews onto GPT for Grok-built PRs; keep auto-review Off.

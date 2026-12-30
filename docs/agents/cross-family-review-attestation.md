# Cross-family review attestation (JOV-18433 / JOV-18479)

The required check **Cross-Family Review Gate** blocks agent pull requests until an allowlisted reviewer from a **different model family** than the builder posts a structured attestation on the **exact head SHA**. PR body prose is never trusted for approval.

## Who can attest

GitHub logins (with or without `[bot]`):

- `gemini-code-assist` (Gemini Neon / Google family)
- `chatgpt-codex-connector` (OpenAI family)
- `copilot-pull-request-reviewer` (Microsoft/OpenAI review surface)
- `greptile-apps`
- `cursor` (only when the builder family is not `cursor`)

Post the attestation as a **PR comment** or in a **pull request review** body. Do not rely on the PR description.

## Writer family

The gate reads builder family from, in order:

1. `Builder-family:` / `Builder-model:` trailers on the head commit message
2. `Builder-family:` / `Builder-model:` lines or `<!-- agent-pr-builder/v1 … -->` on the PR (metadata only — not approval text)

Missing writer family fails closed.

## Attestation format

Include one HTML comment with JSON (schema `cross-family-review/v1`):

```html
<!-- cross-family-review/v1 {"verdict":"APPROVE","headSha":"<40-char-head-sha>","writerFamily":"cursor","reviewerFamily":"google","reviewerModel":"gemini-3-pro","prNumber":12345,"reviewedAt":"2026-12-30T06:00:00.000Z"} -->
```

Fields:

| Field | Required | Notes |
| --- | --- | --- |
| `verdict` | yes | Must be `APPROVE` |
| `headSha` | yes | Exact PR head the review covers |
| `writerFamily` | yes | Must match resolved builder family |
| `reviewerFamily` | yes | Must differ from `writerFamily` |
| `reviewerModel` | no | Used to derive family when omitted |
| `prNumber` | no | Audit only |
| `reviewedAt` | recommended | ISO-8601; used vs `REQUEST_CHANGES` on the same SHA |

Helper (local):

```bash
node -e "import { formatCrossFamilyAttestation } from './scripts/lib/cross-family-review.mjs'; console.log(formatCrossFamilyAttestation({ headSha: process.argv[1], writerFamily: 'cursor', reviewerFamily: 'google', prNumber: Number(process.argv[2]) }));" "$HEAD_SHA" "$PR_NUMBER"
```

## Blocking rules

- No valid attestation on the head → fail (incident class: body-only claim, #30268).
- `REQUEST_CHANGES` on the same `headSha` at or after the attestation timestamp → fail until a newer attestation (#30266).
- Same-family attestation → fail.
- Stale `headSha` in the JSON → fail.

Non-agent PRs (human branches) auto-pass.

## Reviewer prompt (Gemini Neon)

> You are the cross-family reviewer for this agent PR. Read GitHub reviews and diffs only. If you approve the exact head SHA, post a PR comment whose body includes the `cross-family-review/v1` attestation with `verdict: APPROVE`, matching `headSha`, `writerFamily` from builder metadata, and your `reviewerFamily` (not the builder's). If you request changes, submit a GitHub review with `REQUEST_CHANGES` on this head; do not use PR body text as approval.

## Live ruleset

`.github/rulesets/branch-protection.yml` lists this context. The live GitHub ruleset `10512119` is updated only after the gate merges and reports green on real `pull_request` and `merge_group` runs, via the repo's sanctioned ruleset path and `merge-queue-ruleset-verify.yml`.
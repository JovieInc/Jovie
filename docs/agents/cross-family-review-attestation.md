# Cross-family review attestation (JOV-18433 / JOV-18479)

The required check **Cross-Family Review Gate** blocks agent pull requests until an allowlisted reviewer from a **different model family** than the builder posts a structured attestation on the **exact head SHA**. PR body prose is never trusted for approval. Self-declared `reviewerFamily` in JSON is not trusted without a verifiable model or dedicated reviewer login.

## Who can attest

Post as one of these GitHub logins (with or without `[bot]`):

- **`gemini-code-assist`** (preferred — Gemini Neon reviews; Google family)
- `chatgpt-codex-connector` (OpenAI)
- `copilot-pull-request-reviewer` (OpenAI review surface)
- `greptile-apps` (must include `reviewerModel` so family is derivable)

**Not allowed:** `cursor[bot]` and other shared writer/reviewer identities. Composer writers and Neon reviewers must not share one login for attestation. Neon should post through **`gemini-code-assist`**, not the Cursor bot user.

Attestation goes in a **PR comment** or **pull request review** body, not the PR description.

## Writer identity

**Family** — from, in order:

1. `Builder-family:` / `Builder-model:` trailers on the head commit
2. Builder metadata on the PR (`Builder-model` / `Builder-family` / `<!-- agent-pr-builder/v1 … -->`)

**Agent id** — `Builder-session: bc-…` on the PR or commit (Cursor cloud agent id). Required on agent PRs; the reviewer’s `reviewerAgentId` must differ from this writer id.

## Attestation format

One HTML comment with JSON (`cross-family-review/v1`):

```html
<!-- cross-family-review/v1 {"verdict":"APPROVE","headSha":"<40-char-head-sha>","writerFamily":"cursor","writerAgentId":"bc-writer-…","reviewerAgentId":"bc-reviewer-…","reviewerFamily":"google","reviewerModel":"gemini-3-pro","prNumber":12345,"reviewedAt":"2026-12-30T06:00:00.000Z"} -->
```

| Field | Required | Notes |
| --- | --- | --- |
| `verdict` | yes | `APPROVE` |
| `headSha` | yes | Exact PR head |
| `writerFamily` | yes | Matches resolved builder family |
| `writerAgentId` | yes | Matches `Builder-session` on the PR |
| `reviewerAgentId` | yes | Reviewer’s `bc-…` id; must ≠ `writerAgentId` |
| `reviewerModel` | yes for `greptile-apps`; recommended for Neon | Family is taken from the model, not from JSON alone |
| `reviewerFamily` | optional | Must match trusted derivation if present |
| `prNumber` | no | Audit |
| `reviewedAt` | recommended | Compared to `REQUEST_CHANGES` on the same SHA |

Helper:

```bash
node -e "import { formatCrossFamilyAttestation } from './scripts/lib/cross-family-review.mjs'; console.log(formatCrossFamilyAttestation({ headSha: process.argv[1], writerFamily: 'cursor', reviewerFamily: 'google', writerAgentId: process.argv[2], reviewerAgentId: process.argv[3], reviewerModel: 'gemini-3-pro', prNumber: Number(process.argv[4]) }));" "$HEAD_SHA" "$WRITER_BC_ID" "$REVIEWER_BC_ID" "$PR_NUMBER"
```

## Blocking rules

- Missing attestation / invalid agent ids → fail (#30268 class).
- `REQUEST_CHANGES` on the same SHA after attestation → fail until newer attestation (#30266).
- Same `reviewerAgentId` as writer → fail.
- Same model family → fail.
- Shared login (e.g. cursor) or family only in JSON without trusted model/login → fail.

Non-agent PRs auto-pass.

## Reviewer prompt (Gemini Neon)

> Cross-family reviewer for this agent PR. Use the **gemini-code-assist** identity. Read diffs and GitHub reviews only. If you approve the exact head SHA, post a PR comment containing `cross-family-review/v1` with `verdict: APPROVE`, matching `headSha` and builder `writerFamily` / `writerAgentId` from PR metadata, your own `reviewerAgentId` (bc-…), and `reviewerModel` (e.g. gemini-3-pro) so family is verifiable. Do not claim `google` in JSON without a Gemini model. For changes, submit `REQUEST_CHANGES` on this head.

## Live ruleset

`.github/rulesets/branch-protection.yml` lists this context. Live ruleset **10512119** is updated only after the gate merges and reports green on real `pull_request` and `merge_group` runs (`merge-queue-ruleset-verify.yml`).
# Cross-family review (JOV-18433 / JOV-18479)

The required check **Cross-Family Review Gate** blocks agent pull requests until an allowlisted reviewer from a **different model family** than the builder approves the **exact head SHA**. PR body prose is never trusted for approval. Self-declared `reviewerFamily` in JSON is not trusted without a verifiable model or dedicated reviewer login.

## Satisfying the gate (either path)

### (a) Native GitHub `APPROVE` review

A formal **`APPROVED`** pull request review on the **exact `headSha`**, posted as an allowlisted **non-shared** GitHub login whose family is taken from the login map below. No `cross-family-review/v1` comment is required. This is the usual path for **`chatgpt-codex-connector`** and other installed review apps.

### (b) Structured attestation comment

A PR comment or review body containing `<!-- cross-family-review/v1 {…} -->` with `verdict: APPROVE`, matching `headSha`, writer fields, a distinct `reviewerAgentId` (`bc-…`), and (when needed) `reviewerModel` for family derivation. Use when an agent reviewer can paste the block (e.g. future Ovie plane).

## Installed review identities (JovieInc/Jovie)

From org app inventory and live review bots (verify before relying on a new app):

| GitHub login | Family (trusted map) | Typical path |
| --- | --- | --- |
| **`chatgpt-codex-connector`** | `openai` | Native `APPROVE` (installed) |
| `copilot-pull-request-reviewer` | `openai` | Native `APPROVE` when Copilot review runs |
| `greptile-apps` | from `reviewerModel` in attestation | Attestation if model present |
| `gemini-code-assist` | `google` | Native or attestation **only if that app is installed** (not in the 2026-10 inventory snapshot) |
| `cursor` | — | **Blocked** (shared writer/reviewer login) |

`jovie-bot`, `coderabbitai`, `sentry`, and `hyperagent-for-github` are installed but are not cross-family reviewer allowlist entries unless product adds them.

## Writer identity

**Family** — from, in order:

1. `Builder-family:` / `Builder-model:` trailers on the head commit
2. Builder metadata on the PR (`Builder-model` / `Builder-family` / `<!-- agent-pr-builder/v1 … -->`)

**Agent id** — `Builder-session: bc-…` on the PR or commit (Cursor cloud agent id). Required on agent PRs. Attestation path requires `reviewerAgentId` ≠ writer id; native `APPROVE` does not use agent ids.

## Attestation format (path b)

```html
<!-- cross-family-review/v1 {"verdict":"APPROVE","headSha":"<40-char-head-sha>","writerFamily":"cursor","writerAgentId":"bc-writer-…","reviewerAgentId":"bc-reviewer-…","reviewerFamily":"google","reviewerModel":"gemini-3-pro","prNumber":12345,"reviewedAt":"2026-12-30T06:00:00.000Z"} -->
```

## Blocking rules

- No valid native approval or attestation → fail (#30268 class).
- `REQUEST_CHANGES` on the same SHA after approval → fail until newer approval (#30266).
- Same `reviewerAgentId` as writer (attestation only) → fail.
- Same model family → fail.
- Shared login (e.g. `cursor`) → fail.
- Family only in JSON without trusted model/login → fail.

Non-agent PRs auto-pass.

## Reviewer prompt (Codex / OpenAI cross-family)

> Independent cross-family reviewer for this agent PR. Post as **`chatgpt-codex-connector`**. Writer family is in PR metadata (`Builder-family` / `Builder-model`); do not self-review. If you approve the **current head SHA**, submit a GitHub **`APPROVE`** review on that commit (native review is enough). If you need changes, use **`REQUEST_CHANGES`** on that head. Optional: include `cross-family-review/v1` in the review body if your runner has a `bc-…` reviewer id.

## Live ruleset

`.github/rulesets/branch-protection.yml` lists this context. Live ruleset **10512119** is updated only after the gate merges and reports green on real `pull_request` and `merge_group` runs (`merge-queue-ruleset-verify.yml`).
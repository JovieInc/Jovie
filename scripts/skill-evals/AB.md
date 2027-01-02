# Blind A/B for skill and rule edits (JOV-18435)

Extends the existing skill eval stack (`live.mjs`, `dev.evals` Workers AI relay).
Does not introduce a second eval system.

## Fixed tasks

`cases/ab-fixed-tasks.json` holds 15 tasks (`normal`, `deliberate-red`, `invariant`)
with deterministic graders. Add cases beside the skill-eval suite when a review
theme repeats.

## Run

```bash
# Hermetic demo (mock relay, no spend, not a merge receipt):
node scripts/skill-evals/ab-demonstrate.mjs

# Live (included capacity only; CI writes trusted receipts):
WORKERS_AI_TOKEN="$GOLDEN_PATH_REVIEW_WORKERS_AI_TOKEN" \
  node scripts/skill-evals/ab-blind.mjs \
  --file .claude/skills/copywriting/SKILL.md \
  --base "$BASE_SHA" --head "$HEAD_SHA" \
  --out /tmp/ab-receipt.json
```

Official #30292 zero-lift result (not PR-body markers): same command and
`evaluateBlindAb` path as above on
`.claude/skills/skill-roots/SKILL.md` with `cases/ab-fixed-tasks.json` graders.
Transport is `createCoveredAbRun()` → `runRelay` + `callRelay` on the
`dev.evals` route (`apps/web/lib/ai/routing.json`, Workers AI included token).
Evidence is the emitted receipt JSON (`proof: workers-ai-included`,
`results` + `resultsDigest`, `tasksHash`, text digests, `producerRunId` from CI).
Hermetic `ab-demonstrate.mjs` and HTML markers in a PR body are never admissible.

Ship candidate text (B) only when it **beats** A on normal tasks and does **not**
regress deliberate-red or invariant tasks. A tie is zero lift: keep A; do not add
a new rule.

## Merge gate (PR Size Guard)

Skill/rule PRs must pass `ab-pr-gate.mjs` on **pull_request** and **merge_group**:

1. **Revert/delete-only** scoped diffs (pure removals) pass **without** a receipt.
2. On **pull_request**, trusted policy from the protected base runs
   `ab-pr-gate-ci.mjs` once (Workers AI included capacity only), uploads
   `ab-skill-rule-receipts-pr-<n>` artifacts, and enforces with trusted
   `ab-pr-gate.mjs`. Receipts carry `proof: workers-ai-included`, full `results`,
   `resultsDigest`, `tasksHash`, text digests, head, and `producerRunId`.
   CI wall-clock and per-relay budgets fail closed instead of hanging the job.
   The canned relay emulator is test-only and is never admissible proof.
3. On **merge_group**, CI downloads that artifact and **verifies** digests only
   (no second eval). Gate scripts always execute from the base-tip archive, not
   the PR head.
4. PR-body HTML markers are **not** proof. Pasted markers that claim `executed` /
   `ship-candidate` but lack trusted proof **fail** the gate (mock relay,
   emulated proof, capacity-skipped, stale head, zero-lift, unknown proof).

`ab-demonstrate.mjs` writes `status: demonstration` only and must never emit a
merge-ready marker.

## Zero-lift rules

`ab-zero-lift-rules.json` lists rules proposed for deletion after repeated zero-lift
evals, with keep/delete rationale.

## Scoped paths

Prose under `AGENTS.md`, `CLAUDE.md`, `.claude/rules/**`, `canon/**`,
`.claude/skills/**`, `.agents/skills/**` with markdown / mdc / txt extensions.
Machine-readable canon (`*.json`, `*.jsonl`, `*.mjs`, keys) is not agent
context and does not take a skill/rule A/B receipt. Context over
`MAX_AB_CONTEXT_BYTES` (128 KiB) fails closed before the relay — stuffing a
registry into the judge truncates `tests-mock-external` with
`finish_reason: length`.
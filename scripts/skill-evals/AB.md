# Blind A/B for skill and rule edits (JOV-18435)

Extends the existing skill eval stack (`live.mjs`, `dev.evals` Workers AI relay).
Does not introduce a second eval system.

## Fixed tasks

`cases/ab-fixed-tasks.json` holds 15 tasks (`normal`, `deliberate-red`, `invariant`)
with deterministic graders. Add cases beside the skill-eval suite when a review
theme repeats.

## Run

```bash
# Hermetic proof (mock relay, no spend):
node scripts/skill-evals/ab-demonstrate.mjs

# Live (included capacity only; records capacity-skipped without AB_EVAL_CALL_MODULE):
AB_EVAL_CALL_MODULE=/path/to/relay-call.mjs \
  node scripts/skill-evals/ab-blind.mjs \
  --file .claude/skills/copywriting/SKILL.md \
  --base "$BASE_SHA" --head "$HEAD_SHA" \
  --out /tmp/ab-receipt.json
```

Ship candidate text (B) only when it **beats** A on normal tasks and does **not**
regress deliberate-red or invariant tasks. A tie is zero lift: keep A; do not add
a new rule.

## PR receipt

Attach one marker per scoped file:

`<!-- jovie-skill-rule-ab-receipt/v1 {"head":"<sha>","scope":"<path>","verdict":"ship-candidate","scoreA":0.5,"scoreB":0.9,"lift":0.4,"status":"executed"} -->`

`ab-pr-gate.mjs` is a **reported** check (notice, exit 0) until promotion.
Set `AB_RECEIPT_STRICT=true` to enforce.

Scoped paths: `AGENTS.md`, `CLAUDE.md`, `.claude/rules/**`, `canon/**`,
`.claude/skills/**`, `.agents/skills/**`.

## Zero-lift rules

`ab-zero-lift-rules.json` lists rules proposed for deletion after repeated zero-lift
evals, with keep/delete rationale.
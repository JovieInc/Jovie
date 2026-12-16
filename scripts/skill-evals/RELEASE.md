# Release evals

Main pushes touching model sources run the coverage job in Skill evals
(live). The run title carries both commit IDs. The private Fleet automation
“Fleet: ranked skill evals on model pin changes” consumes that workflow's
completion, not the weekly relay job. Compare the IDs before spending.

`node scripts/skill-evals/route.mjs` checks the catalog against behavioral
tasks before scoring routing. The old gaps are paid down in `release-cases.json`
(impact class, task, required case-insensitive regexes). New skills need a
graded task there or in the existing weekly suite. Keep the latter within
its separate 24-call relay limit. A routing pass is not evidence of lift.

From a trusted main checkout, with the private checkout outside this tree:

```
node scripts/skill-evals/release-cli.mjs "$PRIVATE_ROOT" "$BEFORE" "$AFTER"
```

Use full push SHAs. Without a fourth argument this refreshes the private
inventory and prints a plan, never a verdict. For an uncovered route pass
`--unfunded` to record a spending ask and stop. Otherwise the fourth argument
is an operator-provisioned, trusted local ES module path, never event data.
Its default export implements:

- `reserve({model, calls, funding})`: reserve the full call count, returning
  those fields and `overage: false`, or null. No pay-as-you-go fallback.
- `answer({model, prompt, budget})`: one isolated, tool-free request with a
  bounded timeout. Return the decoded `text`, actual `model`, `funding` and
  `overage: false`, or `{exhausted:true}`. No consumer subscription CLI,
  gateway, substitute model, or public logs.

The runner checkpoints each skill in private history, skips completed
head/model/skill keys on retry, and queues `repair` on negative lift or a
drop in with-skill pass rate. A repair must reproduce the failing task
and beat the prior result before promotion. Never publish private receipts
or install model-generated changes automatically.

## Metered proxy gate

[Workers AI is excluded from Startup credits](https://www.cloudflare.com/forstartups/)
since December 1, 2026. A configured relay is not spending permission.
Weekly, manual, PR, paydown and release proxy runs refuse metered inference,
including when the legacy funding override is set. Keep release planning dry
until an included route can reserve the complete batch without overage.
Do not take funding, transport, or runner code from a PR.

- Run the trusted `changed.mjs` from the proposed checkout's working directory
  with repository name, merge-base SHA, head SHA, fresh receipt file and call
  ceiling (maximum 24). The runner checks tracked files, not PR executables.
- `paydown.mjs PRIVATE_ROOT HEAD JOURNAL` uses the ranked catalog with frontend
  first. It resumes matching fingerprints and does not retry a red case unless
  the input changes. Keep the journal private.
- `release-cli.mjs PRIVATE_ROOT BEFORE AFTER --proxy` records exact-model
  evaluation as pending and shares one proxy pass across the changed pins.
  Never label this as an exact-model result.

All three use three pairs per task, no relay retries and no paid fallback.
Every task needs at least two passing with-skill answers and nonnegative
lift. A tie with all six answers wrong is red. A failed request is missing
evidence, never a passing result.

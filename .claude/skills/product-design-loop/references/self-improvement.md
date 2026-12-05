# Self-improvement

The loop improves its own prompts, rubrics and evals the way pstack's
`hillclimb` and `eval` skills do: one change at a time, measured blind against
the current version on a frozen set, kept only if it wins, reverted otherwise.
Nothing self-promotes without that proof, and nothing here can widen what the
loop is allowed to do.

## What gets scored

Every run writes `docs/product/specs/scorecard.jsonl` rows tagged with the
`loop_version` that produced them. `pnpm spec:check --report` summarises them.

| Signal | Source | Good direction |
| --- | --- | --- |
| Prediction hit rate | `outcome` on shipped specs | up |
| Rounds to pass the gate | `gate` rows | down, without the hit rate falling |
| Escapes | a bug or redesign after ship that a reviewer lens should have caught | down |
| Tim overrides | a taste call he reversed, or a ready spec he sent back | down |
| Retros overdue | report `retrosDue` | zero |

The hit rate is the outcome that matters. The others explain why it moved.

## When it runs

Event-driven, never on a clock:

- after each retro with `outcome: miss`,
- after each escape or Tim override,
- after every fifth `gate` row since the last improvement pass.

## The pass

1. **Mine.** Read the scorecard, the misses and the review logs since the last
   pass. Group failures into classes; a class counts after two occurrences
   (pstack `correct`).
2. **Fix at the highest level that works.** In this order: a check in
   `scripts/product/spec-check.mjs` (proved to fail on the past case), then a
   reviewer question or rubric anchor in `reviewers.md`, then a stage
   instruction in `SKILL.md`. Prose is the last resort.
3. **Propose one change.** One hypothesis per pass, in its own PR, never
   mid-task.
4. **Evaluate blind.** Replay the frozen eval set (below) through the current
   and the candidate version. Neither run knows it is an eval. A judge from a
   different model family scores both on the same scale, without knowing which
   is which. Run each side three times.
5. **Promote or revert.** Keep the change only if it beats the baseline on
   every run of the target signal and regresses no other signal. Otherwise
   revert it in full and log the attempt. A plateau means try a different
   hypothesis; it never means lowering the bar.
6. **Record.** Bump `loop_version` in the template, append an `eval` row with
   the baseline, candidate and verdict, and add the case that motivated it to
   the eval set.

Rollback is a revert of that one PR. Because every spec and scorecard row
carries its `loop_version`, outcomes stay attributable to the version that made
them.

## The eval set

`docs/product/specs/evals/` (created by the first improvement pass): past specs
with known outcomes, each with the evidence the loop saw at the time and the
outcome it should have predicted. Seed it from the first shipped specs and from
real failures (Anthropic's guidance: 20 to 50 real cases beat hundreds of
synthetic ones). A case is frozen once added; a wrong case is removed in its
own PR with the reason.

## Never

- Lower `REVIEW_BAR`, relax a check, or drop an eval case to make a candidate win.
- Change its own permissions, tools, spend limits, or outbound reach. Those are
  Tim's and live outside this skill.
- Grade itself with the model family that wrote the change.
- Promote a change without an `eval` row showing the win.

## Exit plan for each trial

A promoted change is re-measured after the next five gated specs or 30 days,
whichever comes first. If the hit rate is lower than before the change, revert
it and log a `miss` on the `eval` row. Every trial ends in keep or revert;
none runs open-ended.

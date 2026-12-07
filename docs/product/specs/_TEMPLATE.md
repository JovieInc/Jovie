---
spec: <slug>
status: draft
linear: <JOV-id once filed>
bottleneck: <rung from canon/PRODUCT.md>
loop_version: 1
reviews:
  product: 0
  design: 0
  benchmark: 0
  architecture: 0
  adversarial: pending
prediction:
  metric: <one metric, from the funnel or bet ledger>
  baseline: <value and where it was read>
  target: <value>
  measure_by: <YYYY-MM-DD>
outcome: pending
---

# <Spec title>

Copy this file to `docs/product/specs/<slug>.md`. Keep the ten headings as
written; `scripts/product/spec-check.mjs` parses them. A `draft` needs only the
frontmatter. Every later status needs every section filled, no placeholders,
and the review scores at or above the bar in `docs/product/specs/README.md`.

## 1. Problem and evidence

What is broken for whom, in one paragraph. Then one bullet per piece of
evidence, each tagged with its basis and a link or path:

- direct: <quoted customer words, a funnel number, a Sentry issue, a Tim ask>
- external: <prior art or a competitor page, with the date you read it>
- reasoned: <an inference, said as one>

At least one `direct:` line. No direct evidence means the next task is evidence
gathering, not this spec.

## 2. Who and the job

The person (artist, DJ, label, fan) and the job they hire Jovie for here.

## 3. Requirements and acceptance examples

- R1: <requirement>
- AE1 (R1): Given <state>, when <action>, then <observable result>.

## 4. Options considered

At least two, one of them doing nothing. For each: what it gets, what it costs,
effort S/M/L/XL. Mark the chosen one and say why in one sentence.

## 5. Competitive benchmark

| Product | How they solve it | Source (read on date) | Where we beat or trail |
| --- | --- | --- | --- |
| <competitor> | <what they do> | <https link>, <YYYY-MM-DD> | <one line> |

At least two rows with links. Parity is not a goal by itself (canon Anti-Goals):
say what we take, what we skip and what we do better.

Use the comparable performance evidence in the
[Decision Framework](../../../canon/OPERATING_SYSTEM.md#scale-and-failure-forecast).

## 6. Design

Flows and states (empty, loading, error, success, partial), the canvas or Pen
link for review, and the design brief path if a surface changes.

## 7. Architecture

Two shapes, sketched as types, signatures or module boundaries. The chosen
shape, and the red-flag check: one owner per piece of state, no shallow
modules, no information leakage, no hand-synced lists, no split ownership.
Link an ADR when the choice is costly to reverse.

### Scale and failure forecast

Fill this in using the
[Decision Framework](../../../canon/OPERATING_SYSTEM.md#scale-and-failure-forecast).
Use section 5 for the comparable benchmark and link any applicable cost contract.

## 8. Done contract

Checks an agent can run that prove the requirements, one per line, each with
its command or test path in backticks. "It compiles" is not evidence.

- AE1: `pnpm --filter @jovie/web exec vitest run <test path>`

## 9. Prediction and kill rule

The metric, baseline, target and date, matching the frontmatter. The kill rule:
by <date>, if <metric> has not moved past <value>, <revert | change direction>.

## 10. Review log

One line per finding that survived review, tagged with the lens and whether it
changed the spec. Findings that were rejected stay rejected here, so later
rounds do not raise them again.

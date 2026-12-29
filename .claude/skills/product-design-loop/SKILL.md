---
name: product-design-loop
description: |
  Use when turning product inputs (Tim's asks, customer feedback, competitor moves,
  analytics and telemetry) into a spec that fresh-context reviewers have
  pressure-tested, benchmarked against competitors and given an architecture
  review, before engineering builds it. Writes docs/product/specs/<slug>.md,
  gates it with scripts/product/spec-check.mjs, and scores its own predictions
  so the loop improves itself. Use when a product ask, feedback theme or
  Linear issue needs a reviewed spec before anyone builds it.
argument-hint: "[Linear issue, theme, or ask] [--unattended]"
author: jovie-agentos
metadata:
  spec-contract: docs/product/specs/README.md
  validator: scripts/product/spec-check.mjs
  self-improvement: references/self-improvement.md
---

# Product design loop

One spine, adopted rather than invented: Every's compound engineering shape
(ideate, brainstorm, plan, doc review, work, compound), run with the gstack
reviews this repo already vendors, and pstack's rules for architecture,
proof-only findings and self-improvement. The research behind it is the Claude
Doc "Product design loop: research and recommendation".

## When to run

- A feature or epic issue is admitted and has no `Spec:` line.
- Intake finds a theme with direct evidence (stage 1) that no spec covers.
- Tim asks for something product-shaped: a new surface, flow or capability.

Skip it for bug fixes, copy changes and anything whose diff fits in one
sentence; those go straight to the lanes.

## Limits

- Intake is read-only. Never write production data, contact a customer or
  anyone outside, or post publicly. Outbound stays Tim's.
- Spend only inside prepaid credits and existing subscriptions. Models are the
  latest pinned aliases from the central model map, never a hard-coded version.
- Taste calls go to Tim one at a time as an HTML artifact with buttons, with a
  screenshot or canvas link. Everything else (correctness, tooling,
  architecture) the loop decides: what would a frontier lab do?
- gstack skills run here write into the spec file, never `~/.gstack`.
- The loop never lowers `REVIEW_BAR`, edits the validator to pass a spec, or
  widens its own permissions. See references/self-improvement.md.

## Stages

Each stage writes into the spec, so a later session can pick it up cold.

1. **Intake.** Pull evidence for the problem. Tag each line `direct:`,
   `external:` or `reasoned:`. Sources, all read-only:
   - Tim's asks: the Linear issue, `EVENT:` lines in canon, the chat brief.
   - Customers: `feedback_items` and `feedback_decisions`
     (`apps/web/lib/db/schema/feedback.ts`), `capability_wants`,
     `user_interviews` summaries, PMF survey, Ovie objections
     (`apps/web/lib/ovie/conversation-insights.server.ts`), Linear customer needs.
   - Competitors: gbrain market signals (`scripts/signals/`), comparison
     content (`apps/web/content/comparisons/`), `docs/product/CAPABILITY_BASELINE.md`.
   - Telemetry: the golden-path funnel (`docs/product/golden-path-funnel.json`),
     signup funnel, Sentry issues, Vercel Web Analytics, Statsig.
   Tim saying he would use it is `direct:` evidence and enough to go on; don't
   wait on interviews or surveys. With no `direct:` evidence at all, stop: file an
   evidence-gathering issue and end.
2. **Synthesis.** Cluster the evidence and name the bottleneck rung from
   `canon/PRODUCT.md`. Write sections 1 and 2.
3. **Options.** Write requirements with acceptance examples (section 3), then at
   least two options, one of them doing nothing (section 4). Use gstack
   `office-hours` forcing questions and `plan-ceo-review` scope modes in
   `autoplan` style: decide, don't ask.
4. **Competitive benchmark.** Read each competitor's own page today and fill
   section 5 with links and dates. Say what we take, skip and beat. Parity
   alone is not a reason (canon Anti-Goals).
5. **Design.** Cover every state. If a surface changes, write the design brief
   (`docs/design/design-brief-template.md`) and a Pen frame; Tim reviews on the
   canvas link, never a download.
6. **Architecture.** Sketch two shapes and pick the one where each piece of
   state has one owner and callers know least. Run the `plan-eng-review` red
   flags. A costly-to-reverse choice gets an arena: independent drafts from
   different model families, judged blind, and an ADR.
7. **Pressure test.** Run the reviewers in references/reviewers.md in parallel,
   each in a fresh context that did not write the spec. A finding survives only
   with evidence: a quote, a link, a failing command. Revise and re-review, up
   to three rounds. Record surviving and rejected findings in section 10 so they
   don't come back.
8. **Gate and hand-off.** Fill the done contract (section 8) and prediction
   (section 9 and frontmatter). Set the scores, set `status: ready`, and run
   `pnpm spec:check`. Add `Spec: docs/product/specs/<slug>.md` to the Linear
   issue. If it is still under the bar after three rounds, leave it
   `in-review` and comment the blocking findings on the issue.
9. **Learn.** On or after `measure_by`, read the metric where the prediction
   said, set `outcome` to `hit`, `miss` or `inconclusive`, and append a `retro`
   row. `pnpm spec:check --report` lists retros that are due.

Append one `scorecard.jsonl` row at each review round (`review`), at the gate
(`gate`, with `rounds`), and at the retro (`retro`, with `outcome`).

## Done means

The spec passes `pnpm spec:check` at `ready`, the Linear issue carries its
`Spec:` line, and the scorecard has its gate row. Engineering builds from the
done contract; the lanes' design gate and certification still apply.

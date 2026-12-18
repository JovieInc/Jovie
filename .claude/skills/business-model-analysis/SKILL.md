---
name: business-model-analysis
description: Use when judging a business model, market, ICP, offer or capability bet for Jovie (e.g. "should we enter micro drama?", "is this offer worth testing?", "can this category make money?"). Separates fixed structural economics from incumbents' operator choices, models Jovie's own version, and ends in a verdict, a plausible Jovie-run margin, must-be-trues and a cheapest test with an exit plan.
---

# Business model analysis

Doctrine: [`canon/BUSINESS_MODELS.md`](../../../canon/BUSINESS_MODELS.md). Read it first.
Judge the business model, not how incumbents happen to run it. Incumbent margins
and strategy are evidence, never a verdict. Never copy a famous operator on the surface.

## Steps (write each answer before the next)

1. **Demand and willingness to pay.** Who pays, for what, and the evidence. No
   demand or no willingness to pay is a structural reject; stop and say so.
2. **Structural unit cost and trend.** Cost per unit of output today, and its
   direction from AI price-performance and learning from scale.
3. **Margin ceiling.** The margin the structure allows after unavoidable costs
   (store fees, licensing, payment rails).
4. **Operator choices.** List what incumbents chose (ad share, growth rate,
   capital allocation, execution). Hold each as a variable. Write the sentence
   "these are operator choices, not structure" about them.
5. **Jovie-run version.** Model the opportunity with Jovie's own assets: artist
   and fan distribution, agent-first free distribution, the creator channel
   factory, music, AI production costs, asymmetric upside.
6. **Platform risk.** What a platform owner (e.g. Apple) could do to the
   category, and the signals to watch.
7. **Verdict.** Output all four:
   - Verdict: pursue / test / reject, with the reason in structural terms.
   - Plausible Jovie-run margin (a range, labeled as an estimate).
   - What must be true (3 to 5 falsifiable conditions).
   - Cheapest test with an exit plan: set length, an end event, and the action
     after it (re-measure, then raise, cut or change).

## Numbers

- Use the default-alive projection in `scripts/competitor-registry/projection.mjs`
  (flat vs declining content-cost curve). The declining curve is an upper bound.
- Label every input: filing, company claim, press estimate, derived, estimate or
  assumption, with source and date.
- Registry data is private (Ops repo, `$JOVIE_PRIVATE_DIR/canon/strategy/competitor-registry/`).
  Never paste competitor numbers, Jovie scenarios or strategy theses into the public repo.

## Process for multi-agent runs

- Independent blind drafts, aggregate by median; do not debate first.
- Pairwise comparisons run twice with order swapped.
- Reconcile only when drafts spread widely.
- Red team reports to the supervisor only.
- Probabilities calibrated and capped at 3–97%; start from outside-view base rates.

## Self-check before you hand in

Run `node scripts/business-model/grade.mjs <analysis.md>`. It fails an analysis
that rejects only on incumbent margins or ad spend, recommends copying a famous
operator, or lacks a verdict, a Jovie-run margin, must-be-trues, or a test with
an exit plan. Fix the analysis, not the grader.

## Failure this skill exists for

2026-12-18: a micro drama analysis rejected the category because incumbents run
thin margins and spend most of their revenue on ads. Both are operator choices. The
rerun separated structure from operator choices and modeled Jovie's own version.

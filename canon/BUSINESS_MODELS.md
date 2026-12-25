# Business models

Status: Canon (inherits from [`OPERATING_SYSTEM.md`](./OPERATING_SYSTEM.md))
Owner: Tim White
Last updated: 2026-12-18

How Jovie judges a business model, an ideal customer, an offer or a capability.
Stated by Tim on 2026-12-18.

## The doctrine

A business model is fixed structural economics:

- demand
- willingness to pay
- content or unit cost, and its trend
- retention
- the structural margin ceiling (store fees and other costs no operator can avoid)
- defensibility

How incumbents operate a model is a separate thing: growth strategy, ad-spend
dependence, capital allocation and execution. Those are operator choices, and
operator choices are an open engineering problem.

- Incumbent margins and strategy are evidence, never a verdict. A category where
  every incumbent runs thin margins because it buys growth with ads is not a
  thin-margin category until the structure says so.
- Never copy famous operators on the surface. Copy nothing because a known
  company does it; model why it works and whether it holds under our structure.

## Decision tree

Run every analysis in this order. Each step writes its answer before the next.

1. **Demand and willingness to pay.** Is there demand, and will someone pay?
   If not, reject here. That is a structural reject.
2. **Structural unit cost and its trend.** What does one unit of output cost,
   and where is it going (AI price-performance, learning from scale)?
3. **Margin ceiling.** What margin does the structure allow after unavoidable
   costs such as store fees?
4. **Operator choices.** List what incumbents chose (ad share, growth rate,
   capital use, execution) and hold each one as a variable, not a constant.
5. **Jovie's version.** Model the opportunity under Jovie's own strategy and
   assets: artist and fan distribution, agent-first free distribution, the
   creator channel factory, music, AI production costs, asymmetric upside.
6. **Platform risk.** Branch on what a platform owner could do to the category
   (for example Apple's stance on it), and name the signals to watch.
7. **Verdict.** Give a verdict, a plausible Jovie-run margin, what must be true,
   and the cheapest test with an exit plan: a set length and an end event that
   triggers a re-measure, then raise, cut or change.

This applies to ICP, offer and capability modeling, and to offer-experiment math.

## Default-alive projection method

Trevor Blackwell's default-alive calculator, extended with a content-cost curve.

```
R(t)    = R0 · (1 + g)^t                       revenue, monthly
profit  = R · (1 − s − m) − C − F              s store share, m marketing share
flat      C = c · R
declining C = c · R · AI(t) · Scale(t)
AI(t)    = (1 − a) + a · (1 − k)^(t / 12)      a = AI share of content cost
Scale(t) = (cumulative output / first year)^log2(1 − L)
```

- Fixed costs `F` stay flat, so they amortize as revenue grows.
- Marketing and store share stay at observed levels. They are operator choices,
  so the projection does not reward or punish them; step 4 varies them.
- Dials: `k` is the yearly LLM price decline, `L` the learning rate. Each is
  the median of logged, sourced, dated observations. A new observation reruns
  the projection. Events, never timers.
- Every input carries a label: filing, company claim, press estimate, derived,
  estimate or assumption, with its source and date.
- Savings may be competed away, so the declining curve is an upper bound and
  the flat curve a floor.

Code: [`scripts/competitor-registry/projection.mjs`](../scripts/competitor-registry/projection.mjs).
Page renderer: `scripts/competitor-registry/render-page.mjs`. The registry data
lives in the private Ops repo; this public repo holds only the method.

## Analysis process

From research on agent swarms:

- Independent blind drafts, aggregated by median, beat debate.
- Pairwise comparisons run twice with the order swapped.
- Reconcile only when the spread between drafts is high.
- The red team reports to the supervisor only, not to the drafters.
- Probabilities are calibrated and capped at 3–97%.
- Start from outside-view base rates, then adjust.
- Evals come from real failures and rerun on every model release.

## Enforcement

- Skill: [`.claude/skills/business-model-analysis/SKILL.md`](../.claude/skills/business-model-analysis/SKILL.md).
- Skill eval: `scripts/skill-evals/cases/business-model-analysis.json`.
- Grader: [`scripts/business-model/grade.mjs`](../scripts/business-model/grade.mjs)
  scores an analysis against this doctrine. It fails an analysis that rejects on
  incumbent margins alone, recommends copying a famous operator, or gives a test
  without an exit plan.
- Offer hunter: [`scripts/offer-hunter/score.mjs`](../scripts/offer-hunter/score.mjs)
  ranks one-offer businesses by verified revenue, Jovie fit, sourced complaints
  and unserved segments, names each candidate's next step and gates every
  experiment at 3 paid starts per 100 qualified visitors by default. It fails the
  run when a figure or complaint lacks a source URL and date, when spend is
  outside included usage without Tim's approval, or when an experiment sends
  outbound without his approval. `evaluate()` reports rank accuracy and cost per
  surfaced experiment. The data lives in the private Ops repo
  (`canon/strategy/offer-hunter/`).

# Reviewers

Each reviewer runs in a fresh context with the spec, the evidence it cites,
and nothing the author wrote along the way. Reviewers flag and score; they
never edit the spec. Run them in parallel. Use a different model family from
the author where one is available (Summer's `company_reasoning_request`
already pairs Opus with an attacker from another vendor).

Every reviewer returns:

```json
{ "lens": "design", "score": 6, "to_reach_10": "...", "findings": [
  { "claim": "...", "evidence": "quote, link or command", "severity": "P0|P1|P2" } ] }
```

A finding without evidence is dropped. Findings already rejected in section 10
are not raised again unless new evidence appears.

## Product lens (score 0-10)

Adapted from Every's `product-lens-reviewer` and gstack's `plan-ceo-review`.

- Is this the right problem? What happens if we do nothing?
- Does the evidence say customers want this, or is it our opinion?
- Is there an option with 80% of the value at 20% of the cost?
- Does it move the named bottleneck, and does the prediction follow from it?
- 10 means: direct evidence, the cheapest option that moves the metric, and a
  prediction someone could prove wrong.

## Design lens (score 0-10)

Adapted from gstack's `plan-design-review` passes and Every's
`design-lens-reviewer`. Score each, report the lowest:

- Information architecture: is the one thing the user came for obvious?
- State coverage: empty, loading, error, success, partial.
- Journey: what the user feels at each step, not only what they click.
- AI slop risk: does it look like a generic SaaS template? Check DESIGN.md
  and the house rules (no grid lines, greys first, one accent per section).
- Design system: tokens and components that exist, no new one-offs.
- Responsive and accessible.
- Unresolved decisions: anything left for the builder to guess.

## Benchmark lens (score 0-10)

The stage the published packs lack.

- Are the competitor rows read from their own pages, with dates?
- Does the spec name where we beat, match or trail each one, and why that is
  the right call for an independent artist?
- Is there a better solution in a neighbouring field (ticketing, creator
  tools, commerce) the spec missed?
- 10 means: a reviewer could not find a competitor approach that beats the
  chosen option on the spec's own metric.

## Architecture lens (score 0-10)

Adapted from pstack's `architect` and gstack's `plan-eng-review`.

- Were two shapes considered? Does each piece of state have one owner?
- Red flags: shallow module, information leakage, split ownership,
  hand-synced list, pass-through layer, temporal coupling.
- Does it follow the data architecture ADR and the server/client boundaries?
- Failure paths: what fails, how it repairs, and that nothing fails silently.
- Is every done-contract check runnable as written?

## Adversarial pass (pass or fail)

Review the spec against the
[Scale and failure forecast](../../../../canon/OPERATING_SYSTEM.md#scale-and-failure-forecast).
Return it for revision if the forecast is missing or unsupported. Cite the
omission or a concrete counterexample in the finding and mark the pass as fail.

Adapted from pstack's `interrogate`: try to break the spec.

- Construct the user, the data or the sequence that makes the plan fail.
- A finding counts only if you can show it: a counterexample, a command, a
  page that contradicts the spec.
- Fail if any P0 survives. Otherwise pass.

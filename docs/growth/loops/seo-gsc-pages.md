# Growth loop brief: seo-gsc-pages

**Loop id:** seo-gsc-pages
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

Artists and managers arriving from Google Search on programmatic or editorial Jovie SEO pages.

## Channel

Organic search (Google Search Console demand → landing pages). Attribution keys: `utm_campaign=seo-gsc-pages`, `source=google` + `medium=organic`, or SEO landing `routeKind` on first touch.

## Offer

Claim your free Jovie artist profile from the page CTA.

## Front door

SEO landing pages → `/start` (qualify chat).

## Copy template

None (on-page SEO copy managed in the content system).

## Success (activation number)

**Activated creators** (`activated_creators`). Visits and claim-starts are funnel diagnostics, not the loop score.

## Unit economics

Design-time economics: YC and Neon must review this block (`unitEconomicsReviewed`) before implementation. Registry mirror: `contract.unitEconomics`.

- **Cost per activated creator (USD):** TODO
- **Reward or offer cost (USD):** 0 (free profile offer on SEO pages)
- **Payback assumptions:** TODO: content and SEO maintenance cost per activated creator; payback vs plan LTV once modeled.
- **Fraud or abuse cap logic:** Registry guardrail — share of indexed pages with zero impressions after 30 days ≤ 0.8 (threshold 0.8).
- **Plan price used (USD):** TODO

## Notes

Live for attribution and dead-man monitoring. No outbound sends; gate records still required before auto-start style expansion.
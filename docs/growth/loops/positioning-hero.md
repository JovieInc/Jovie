# Growth loop brief: positioning-hero

**Loop id:** positioning-hero
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

Visitors on `/artist-profiles` and other owned pages participating in the positioning experiment (`canon/positioning-variants.json`).

## Channel

Owned-page A/B via content-record experiment weights (homepage arms stay audience-neutral).

## Offer

Claim your free Jovie artist profile, with hero copy determined by the assigned positioning variant.

## Front door

`/artist-profiles` → `/start` (claim / qualify chat).

## Copy template

`positioning-hero-variant` (content-record controlled).

## Success (activation number)

**Activated creators** only. Variant winners are chosen on uplift to `activated_creators`, not on claim-start or bounce alone.

## Unit economics

Design-time economics: YC and Neon must review this block (`unitEconomicsReviewed`) before implementation. Registry mirror: `contract.unitEconomics`.

- **Cost per activated creator (USD):** TODO
- **Reward or offer cost (USD):** 0 (copy experiment; no cash reward)
- **Payback assumptions:** TODO: experiment and content cost per incremental activated creator vs control.
- **Fraud or abuse cap logic:** Registry guardrail — bounce rate increase vs control ≤ 0.10 (threshold 0.1).
- **Plan price used (USD):** TODO

## Notes

Marketing-owned loop. Offline persona panel gates which variants may go live; registry gates (including YC + Neon) gate automated expansion.
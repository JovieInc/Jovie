# Growth loop brief: jovie-spotted-drafts

**Loop id:** jovie-spotted-drafts
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

Consented or claimed artists only (and their audiences) around real release or milestone moments — no cold mentions and no implied endorsement.

## Channel

@meetjovie organic posts drafted in Ovie; Tim approves each draft. No @mentions, no automated replies, no DMs.

## Offer

Invite viewers to claim a free Jovie artist profile like the artists Jovie spotlights.

## Front door

`/start` with loop UTMs for signup and onboarding.

## Copy template

`meetjovie-spotted-post` (approved per post).

## Success (activation number)

**Activated creators** per `canon/growth-activation.json`. Likes or clicks without finished onboarding are diagnostics only.

## Unit economics

Design-time economics: YC and Neon must review this block (`unitEconomicsReviewed`) before implementation. Registry mirror: `contract.unitEconomics`.

- **Cost per activated creator (USD):** TODO
- **Reward or offer cost (USD):** 0 (organic post; no cash reward)
- **Payback assumptions:** TODO: include Tim/Ovie draft time per post; payback vs plan LTV once modeled.
- **Fraud or abuse cap logic:** Registry guardrail — artist objection or takedown requests; threshold 0 (any request triggers review).
- **Plan price used (USD):** TODO

## Notes

Outbound in the registry sense (public posts). Tim approval on each post remains separate from loop auto-start gate records.
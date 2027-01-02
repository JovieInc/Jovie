# Growth loop brief: ig-scene-gating

**Loop id:** ig-scene-gating
**Status:** removed from registry (JOV-18453 Neon review; archived brief only)
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

Artists who request to follow a private per-city or per-genre Jovie scene Instagram account before its public launch day.

## Channel

Instagram follow requests (manual capture; no Instagram API). Operators or Lola map handles into the waitlist.

## Offer

Join the scene waitlist; the account opens publicly on launch day and demand is recognized in Jovie.

## Front door

`/start` with `utm_source=ig_scene` and `utm_campaign=ig-scene-gating`.

## Copy template

None (operator-driven capture).

## Success (activation number)

**Activated creators** after waitlist admission and completed onboarding — not follow requests alone.

## Unit economics

Design-time economics: YC and Neon must review this block (`unitEconomicsReviewed`) before implementation. Registry mirror: `contract.unitEconomics` (loop **rejected** — block kept for audit).

- **Cost per activated creator (USD):** TODO
- **Reward or offer cost (USD):** TODO
- **Payback assumptions:** TODO: loop rejected in registry; economics retained for audit only.
- **Fraud or abuse cap logic:** Registry guardrail — waitlist join rate per 100 follow requests ≥ 0.05 (threshold 0.05).
- **Plan price used (USD):** TODO

## Notes

System does not send outbound DMs. Expansion stays capped until YC and Neon pass the current loop version.
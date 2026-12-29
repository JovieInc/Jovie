# Growth loop brief: artist-referral

**Loop id:** artist-referral  
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

New artists who sign up using a referral code or link from an already admitted Jovie artist.

## Channel

In-product referral (`apps/web/lib/referrals`), tracked with `utm_source=referral`, `utm_medium=code`.

## Offer

Join Jovie through a trusted referral from a peer artist (program terms in-product).

## Front door

`/signup` with referral code, then `/start` for onboarding.

## Copy template

None (referral UX is in-app).

## Success (activation number)

**Activated creators** — referred signups must finish onboarding to count. Paid conversion is downstream, not the loop optimization target.

## Commission (Tim, 2026-12-29)

Admitted referrers earn **50% of subscription revenue** from referred paying artists for **24 months** after conversion. **No per-conversion USD cap** (supersedes the retired $12/registry guardrail). Payout wiring is not live yet; terms are recorded on the loop contract.

## Guardrail

Monitor **self-referral and duplicate referral abuse** (threshold 0.02). Not a commission spend cap.

## Notes

Pilot. **YC agent pressure test of unit economics is still pending** before ramping volume. YC validation and Neon review gate records remain required; do not auto-start outreach.
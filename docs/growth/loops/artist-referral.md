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

## Notes

Pilot; commission guardrail applies separately. YC and Neon review the loop contract version before ramping volume.
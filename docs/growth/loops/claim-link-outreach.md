# Growth loop brief: claim-link-outreach

**Loop id:** claim-link-outreach  
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

Qualified independent artists in the admin leads pipeline: contacts vetted for outreach with a minted profile claim link.

## Channel

Outbound DM (Instantly or equivalent) with a tracked claim link (`utm_source=claim_link`, `utm_medium=dm`, `utm_campaign=claim-link-outreach`).

## Offer

Free Jovie artist profile via a personalized claim link that opens a prefilled claim path.

## Front door

`/artist/claim` (tokenized claim) handing off to `/start` for qualification and onboarding.

## Copy template

`outreach-claim-link-dm` (Tim must approve template + audience before any send).

## Success (activation number)

One **activated creator**: external user completes onboarding (`creator_profiles.onboarding_completed_at` set). See `canon/growth-activation.json` (`activated_creators`). Loops do not score on claim alone or on paid conversion for RSI.

## Notes

Outbound is default-off. Auto-start requires every gate in the registry contract, including `yc_validation` and `neon_review` pinned to this loop version hash.
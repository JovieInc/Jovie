# Growth loop brief: claim-link-outreach

**Loop id:** claim-link-outreach
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

Qualified independent artists in the admin leads pipeline: contacts vetted for outreach with a minted profile claim link.

## Channel

Outbound **email only** (no DM): Instantly or equivalent with a tracked claim link (`utm_source=claim_link`, `utm_medium=email`, `utm_campaign=claim-link-outreach`).

## Offer

Free Jovie artist profile via a personalized claim link that opens `/claim/[token]`.

## Front door

`/claim/[token]` handing off to `/start` for qualification and onboarding.

## Copy template

**Slot:** `claim-link-outreach-email` — Tim must approve final copy in this slot before any send. `copyTemplateId` stays null until approved prose is pinned; the slot id is included in `loopVersionSha256`.

## Success (activation number)

One **activated creator**: external user completes onboarding (`creator_profiles.onboarding_completed_at` set). Funnel stage `onboarding_complete`. See `canon/growth-activation.json` (`activated_creators`).

## Guardrails

Opt-out or complaint rate ≤ **0.1%** (`threshold: 0.001`).

## Notes

Outbound is default-off. Auto-start requires every gate in the registry contract, including `yc_validation` and `neon_review` pinned to this loop version hash.
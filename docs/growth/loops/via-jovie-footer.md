# Growth loop brief: via-jovie-footer

**Loop id:** via-jovie-footer
**Hand to:** Tim's YC agent and Gemini Neon (review-only)

## Who

Visitors who view a public Jovie artist profile or an artist email signature that includes the Via Jovie footer link.

## Channel

Passive product referral: footer on profiles and email signatures (no outbound message from Jovie).

## Offer

Start your free Jovie artist profile — same artist signup offer as the main product.

## Front door

`/start` (qualify chat) with Via Jovie UTM parameters on the link.

## Copy template

None (product surface; no outbound copy template).

## Success (activation number)

**Activated creators** (`activated_creators`): onboarding completed. Referral clicks that only browse without finishing onboarding do not count as success.

## Unit economics

Design-time economics: YC and Neon must review this block (`unitEconomicsReviewed`) before implementation. Registry mirror: `contract.unitEconomics`.

- **Cost per activated creator (USD):** TODO
- **Reward or offer cost (USD):** 0 (passive footer link; no cash reward)
- **Payback assumptions:** TODO: attribute incremental activated creators to footer exposure; payback vs plan LTV once costs are modeled.
- **Fraud or abuse cap logic:** Registry guardrail — profile bounce rate on profiles with the footer ≤ 0.05 (threshold 0.05).
- **Plan price used (USD):** TODO

## Notes

Pilot status today; expansion caps stay at zero until all contract gates, including YC and Neon reviews for the current loop version, record pass.
/**
 * Hand-written trial, no-card, price and cancellation claims. Published offer
 * truth lives in lib/billing/offer claims(); typing the claim by hand lets it
 * drift from what billing sells. Applied by the copy gate to page and
 * component JSX, and to any registered path on added lines. Registered
 * modules keep their legacy claims under the offer-claims baseline
 * (scripts/invariants/offer-claims), so this is not part of COPY_RULES, which
 * also lints whole files and runtime sends.
 */
export const HAND_WRITTEN_OFFER_CLAIM = {
  id: 'hand-written-offer-claim',
  pattern:
    /\bfree trial\b|\b\d+[- ]days?\s+(?:free\s+)?(?:trial|free)\b|\b(?:pro|your|the)\s+trial\b|\bno\s+(?:credit\s+)?cards?\b|\bcards?\s+(?:required|needed)\b|\bwithout\s+(?:a\s+)?(?:credit\s+)?card\b|\bfree forever\b|\bcancel\s*any\s?time\b|\$\s?\d[\d,.]*\s?(?:\/\s?(?:mo|month|yr|year)\b|per\s+(?:month|year)\b)/i,
  message:
    'Trial, no-card, price and cancellation claims are published offer truth. Render them from lib/billing/offer claims(), never type them by hand.',
} as const;

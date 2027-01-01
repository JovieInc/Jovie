# SEO/AEO page format

Rules for every compare page and buyer-question page on jov.ie.

1. **Answer in the first two sentences.** Name the person and situation, then the product choice.
2. **Title under 60 characters.** Prefer a title that already includes "Jovie" so the tab does not double the brand.
3. **Self-contained short sections.** Each section should still make sense when quoted alone.
4. **Visible FAQ.** Do not collapse answers. Use `FaqSection` with `disclosure="static"` on compare pages.
5. **No answers inside images.** Screenshots illustrate; copy states the fact.
6. **Proof for every claim.** Bind `claimIds` to receipts in `content/published-claims.ts` with source URL and check date.
7. **CTA:** `Claim your profile`.
8. **Honest, specific, no hedging fluff.** Do not lead with "It depends." Do not use unverifiable superlatives.
9. **Internal links.** Every `/compare/[slug]` page links to `/compare` and to sibling compare pages. The marketing footer links `/compare`.
10. **Ship through the merge queue only.** Content and links only in this loop. No schedulers, workflow crons, controllers, or orchestration code.

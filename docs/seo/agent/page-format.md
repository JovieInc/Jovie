# SEO/AEO page format

Rules for every compare page and buyer-question page on jov.ie.

1. **Answer in the first two sentences.** Name the person and situation, then the product choice.
2. **Title under 60 characters.** Prefer a title that already includes "Jovie" so the tab does not double the brand.
3. **Self-contained short sections.** Each section should still make sense when quoted alone.
4. **Visible FAQ.** Do not collapse answers. Compare pages render each question and answer in the page body.
5. **Visible revision date.** Compare pages show `Last updated` with a `<time datetime>` value.
6. **No answers inside images.** Screenshots illustrate; copy states the fact.
7. **Proof for every claim.** Bind `claimIds` to receipts in `content/published-claims.ts` with source URL and check date.
8. **CTA:** `Claim your profile`.
9. **Honest, specific, no hedging fluff.** Do not lead with "It depends." Do not use unverifiable superlatives.
10. **Internal links.** Every `/compare/[slug]` page links to `/compare` and to sibling compare pages. The marketing footer links `/compare`.
11. **Ship through the merge queue only.** Content and links only in this loop. No schedulers, workflow crons, controllers, or orchestration code.

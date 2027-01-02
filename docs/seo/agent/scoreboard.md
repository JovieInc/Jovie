# SEO/AEO scoreboard

Missing readings stay unknown. Never write zero for a metric you did not measure.

## Baseline (2027-01-01, from JOV-18212 plan comment)

| Metric | Value | Notes |
| --- | --- | --- |
| Sitemap URLs | 102 | Measured ~11:15 AM PT via curl |
| Non-`/tim` sitemap URLs | 44 | Leading surface for marketing/compare/blog work |
| Search visitors (30 days to Dec 26) | 6 | Bing 4, Google 2 (charter receipt) |
| Compare pages | 2 | `/compare/linktree`, `/compare/linkfire` before slice 1 |
| `/brand` in sitemap | no | Indexable page missing (JOV-16559) |

## After JOV-18212 slice 1 (expected)

| Metric | Target |
| --- | --- |
| Sitemap includes `/brand` | yes |
| Compare pages | 3 (`feature-fm` added) |
| Compare pages with inbound hub + footer path | 100% |
| Organic search visitors / activated creators | unknown until next measurement window |

## North star

Activated creators from organic search or an AI answer (`seo-gsc-pages` loop).

## Guardrails

- Compare pages with inbound links = 100% (ratchet in `lib/seo/ratchet.ts`)
- Share of indexed pages with zero impressions after 30 days ≤ 0.8 (existing loop)
- No owned schedulers/controllers in this loop (merge-queue content PRs only)

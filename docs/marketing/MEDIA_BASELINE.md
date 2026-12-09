# Marketing media baseline

Regenerate from the repository root with `pnpm --silent media:baseline --markdown`.

The inventory covers manifest-listed product shots (one AVIF per capture),
generated plates, and static Open Graph images. The 2.40:1 column measures
editorial eligibility by dimensions alone. Product captures and Open Graph
images can have different slot requirements.

Chroma and luma measurements reuse the art-direction image analyzer.
Secondary hue is the largest nonadjacent hue bin as a share of chromatic
pixels. Luma residual measures local texture on a sample up to 96 × 96.
The report records observations for the quality gate in JOV-16603.

Editorial ratio matches: 0 of 18 assets.

| Asset | Kind | Dimensions | 2.40:1 | Chromatic pixels | Secondary hue | Luma residual |
| --- | --- | --- | --- | --- | --- | --- |
| `apps/web/public/product-shots/profile-hero-desktop.avif` | Product shot | 1640 × 1172 | No | 11.8% | 10.9% | 7.36 |
| `apps/web/public/product-shots/setup-claim-handle.avif` | Product shot | 696 × 376 | No | 0.0% | 0.0% | 9.54 |
| `apps/web/public/product-shots/setup-connect-music.avif` | Product shot | 972 × 530 | No | 0.0% | 0.0% | 3.48 |
| `apps/web/public/product-shots/setup-share-profile.avif` | Product shot | 764 × 568 | No | 0.0% | 0.0% | 2.53 |
| `apps/web/public/assets/generated/homepage-hero-technical-texture-v1.webp` | Generated plate | 1672 × 941 | No | 12.4% | 0.0% | 0.78 |
| `apps/web/public/og/about.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 3.04 |
| `apps/web/public/og/alternatives-link-in-bio.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 3.71 |
| `apps/web/public/og/alternatives-linktree.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 4.38 |
| `apps/web/public/og/alternatives.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 1.62 |
| `apps/web/public/og/api-versioning.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 4.34 |
| `apps/web/public/og/cli.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 2.54 |
| `apps/web/public/og/compare-linkfire.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 2.05 |
| `apps/web/public/og/compare-linktree.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 2.12 |
| `apps/web/public/og/compare.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 2.01 |
| `apps/web/public/og/default.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 2.92 |
| `apps/web/public/og/developers.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 3.30 |
| `apps/web/public/og/download.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 3.68 |
| `apps/web/public/og/support.png` | Open Graph | 1200 × 630 | No | 1.5% | 0.0% | 2.61 |

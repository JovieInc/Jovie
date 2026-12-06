# Marketing media baseline

**0 of 72** checked-in assets match the exact editorial aspect. **61 of 72** pass chroma.

The benchmark compares checked-in mood plates, hero images, product shots, product screenshot aliases and static OG images against a common 2.40:1 source-framing target. Existing placements may use different framing. Runtime-generated images are outside this inventory. The baseline measures chroma for every asset so future runs can compare both checks.

Use `pnpm media:score <file|dir>` to check PNG, JPEG, WebP or AVIF stills. Use `--wide` when the slot calls for exact 2:1. The command writes JSON and Markdown reports to a temporary directory or the directory supplied with `--out`. It skips chroma after a framing failure and exits 1 if any asset fails a check. An input or processing error exits 2.

Regenerate with `pnpm --silent media:score --baseline > docs/marketing/MEDIA_QUALITY_BASELINE.md`.

## Worst five by aspect deviation

| Asset | Size | Aspect deviation | Chroma | Secondary hue | Orange pixels |
| --- | ---: | ---: | --- | ---: | ---: |
| apps/web/public/product-screenshots/artist-spec-geo-insights-desktop.png | 720 × 1768 | 83.03% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/release-sidebar-detail.png | 776 × 1768 | 81.71% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/artist-spec-opinionated-design-mobile.png | 780 × 1688 | 80.75% | Fail | 28.14% | 0.05% |
| apps/web/public/product-screenshots/profile-phone.png | 780 × 1688 | 80.75% | Pass | 1.20% | 0.00% |
| apps/web/public/product-screenshots/release-deep-end-phone.png | 780 × 1688 | 80.75% | Fail | 26.47% | 0.08% |

## Inventory

| Asset | Size | Aspect deviation | Chroma | Secondary hue | Orange pixels |
| --- | ---: | ---: | --- | ---: | ---: |
| apps/web/public/assets/generated/homepage-hero-technical-texture-v1.webp | 1672 × 941 | 25.97% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/alternatives-link-in-bio.webp | 1280 × 720 | 25.93% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/alternatives-linktree.webp | 1280 × 720 | 25.93% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/api-versioning-hero.webp | 1536 × 1024 | 37.50% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/artist-notifications.webp | 1536 × 1024 | 37.50% | Fail | 21.35% | 0.00% |
| apps/web/public/images/hero/changelog-version.webp | 1672 × 941 | 25.97% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/compare-linkfire.webp | 1280 × 720 | 25.93% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/compare-linktree.webp | 1672 × 941 | 25.97% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/developers-hero.webp | 1672 × 941 | 25.97% | Pass | 0.00% | 0.00% |
| apps/web/public/images/hero/tim-profile.avif | 512 × 512 | 58.33% | Fail | 29.16% | 4.77% |
| apps/web/public/og/about.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/alternatives-link-in-bio.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/alternatives-linktree.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/alternatives.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/api-versioning.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/cli.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/compare-linkfire.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/compare-linktree.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/compare.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/default.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/developers.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/download.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/og/support.png | 1200 × 630 | 20.63% | Pass | 0.00% | 0.04% |
| apps/web/public/product-screenshots/artist-spec-audience-quality-desktop.png | 1680 × 858 | 18.41% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/artist-spec-creator-menu-mobile.png | 680 × 476 | 40.48% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/artist-spec-geo-insights-desktop.png | 720 × 1768 | 83.03% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/artist-spec-opinionated-design-mobile.png | 780 × 1688 | 80.75% | Fail | 28.14% | 0.05% |
| apps/web/public/product-screenshots/artist-spec-press-assets-mobile.png | 700 × 660 | 55.81% | Fail | 29.28% | 1.74% |
| apps/web/public/product-screenshots/artist-spec-sync-settings-desktop.png | 1440 × 1090 | 44.95% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/artist-spec-tracked-links-desktop.png | 1840 × 948 | 19.13% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/audience-crm.png | 2880 × 1800 | 33.33% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/design-studio-music-ai-command.png | 2880 × 1800 | 33.33% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/design-studio-shell-library.png | 2880 × 1800 | 33.33% | Fail | 18.78% | 0.12% |
| apps/web/public/product-screenshots/design-studio-shell-lyrics.png | 2880 × 1800 | 33.33% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/design-studio-shell-track.png | 2880 × 1800 | 33.33% | Pass | 2.44% | 0.02% |
| apps/web/public/product-screenshots/profile-desktop.png | 2880 × 1800 | 33.33% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/profile-phone.png | 780 × 1688 | 80.75% | Pass | 1.20% | 0.00% |
| apps/web/public/product-screenshots/profile-state-capture.png | 716 × 824 | 63.79% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/profile-state-release.png | 716 × 416 | 28.29% | Pass | 13.73% | 0.00% |
| apps/web/public/product-screenshots/profile-state-shows.png | 716 × 1366 | 78.16% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/release-deep-end-phone.png | 780 × 1688 | 80.75% | Fail | 26.47% | 0.08% |
| apps/web/public/product-screenshots/release-landing-desktop.png | 2880 × 1800 | 33.33% | Pass | 1.12% | 0.00% |
| apps/web/public/product-screenshots/release-sidebar-detail.png | 776 × 1768 | 81.71% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/release-sidebar-platforms.png | 772 × 474 | 32.14% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/release-take-me-over-phone.png | 780 × 1688 | 80.75% | Pass | 0.96% | 0.01% |
| apps/web/public/product-screenshots/release-tasks-active.png | 1624 × 1198 | 43.52% | Pass | 11.59% | 0.29% |
| apps/web/public/product-screenshots/releases-dashboard-full.png | 2880 × 1800 | 33.33% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/releases-dashboard-sidebar.png | 2880 × 1800 | 33.33% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/template-profile-live-phone.png | 780 × 1264 | 74.29% | Pass | 0.81% | 0.00% |
| apps/web/public/product-screenshots/tim-white-profile-alerts-fallback-phone.png | 780 × 1688 | 80.75% | Pass | 14.69% | 0.06% |
| apps/web/public/product-screenshots/tim-white-profile-contact-phone.png | 780 × 1688 | 80.75% | Pass | 2.08% | 0.00% |
| apps/web/public/product-screenshots/tim-white-profile-events-empty-phone.png | 780 × 1688 | 80.75% | Pass | 14.69% | 0.06% |
| apps/web/public/product-screenshots/tim-white-profile-listen-phone.png | 780 × 1688 | 80.75% | Pass | 15.79% | 0.13% |
| apps/web/public/product-screenshots/tim-white-profile-live-desktop.png | 2880 × 1800 | 33.33% | Pass | 0.56% | 0.07% |
| apps/web/public/product-screenshots/tim-white-profile-live-phone.png | 780 × 1688 | 80.75% | Fail | 28.14% | 0.05% |
| apps/web/public/product-screenshots/tim-white-profile-mainstream-desktop.png | 2880 × 1800 | 33.33% | Fail | 35.22% | 0.12% |
| apps/web/public/product-screenshots/tim-white-profile-more-menu-phone.png | 780 × 1688 | 80.75% | Fail | 21.92% | 0.02% |
| apps/web/public/product-screenshots/tim-white-profile-pay-phone.png | 780 × 1688 | 80.75% | Pass | 2.08% | 0.00% |
| apps/web/public/product-screenshots/tim-white-profile-presave-phone.png | 780 × 1688 | 80.75% | Pass | 16.03% | 0.05% |
| apps/web/public/product-screenshots/tim-white-profile-sparse-phone.png | 780 × 1688 | 80.75% | Pass | 0.00% | 0.00% |
| apps/web/public/product-screenshots/tim-white-profile-subscribe-phone.png | 780 × 1688 | 80.75% | Pass | 10.77% | 0.50% |
| apps/web/public/product-screenshots/tim-white-profile-tour-nearby-phone.png | 780 × 1688 | 80.75% | Pass | 14.69% | 0.06% |
| apps/web/public/product-screenshots/tim-white-profile-tour-phone.png | 780 × 1688 | 80.75% | Fail | 30.32% | 0.05% |
| apps/web/public/product-screenshots/tim-white-profile-video-phone.png | 780 × 1688 | 80.75% | Fail | 30.32% | 0.07% |
| apps/web/public/product-shots/profile-hero-desktop.avif | 1640 × 1172 | 41.70% | Pass | 10.86% | 0.12% |
| apps/web/public/product-shots/profile-hero-desktop.webp | 1640 × 1172 | 41.70% | Pass | 10.46% | 0.08% |
| apps/web/public/product-shots/setup-claim-handle.avif | 696 × 376 | 22.87% | Pass | 0.00% | 0.00% |
| apps/web/public/product-shots/setup-claim-handle.webp | 696 × 376 | 22.87% | Pass | 0.00% | 0.00% |
| apps/web/public/product-shots/setup-connect-music.avif | 972 × 530 | 23.58% | Pass | 0.00% | 0.00% |
| apps/web/public/product-shots/setup-connect-music.webp | 972 × 530 | 23.58% | Pass | 0.00% | 0.00% |
| apps/web/public/product-shots/setup-share-profile.avif | 764 × 568 | 43.96% | Pass | 0.00% | 0.00% |
| apps/web/public/product-shots/setup-share-profile.webp | 764 × 568 | 43.96% | Pass | 0.00% | 0.00% |

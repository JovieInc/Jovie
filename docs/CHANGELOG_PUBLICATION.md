# Changelog Publication & Writing Contract

`CHANGELOG.md` is the single durable record. The web app projects it into audience-specific surfaces:

| Audience | Marker `audience` | Where it renders | Tone & vocabulary |
| --- | --- | --- | --- |
| **Artists** | `"artists"` (legacy `"public"` aliases here) | `/changelog`, `/changelog/feed.xml`, `/changelog/rss.xml`, `/changelog/feed.json`, `/changelog/whats-new.json`, in-app What's New | Plain artist language, benefit first. Zero API, CLI, MCP, PR, CI, or vendor jargon. |
| **Developers** | `"developers"` | `/developers#developer-changelog`, `CHANGELOG.md` | Crisp technical language for public API, CLI, MCP, SDK, and agent-tool integrators. Zero internal infra/vendor/CI leaks. |
| **Internal** | `{"releaseWorthy":false}` | Git history and PRs only | Never shown on any public changelog surface. |

Subscriptions are unchanged; publishing a digest does not send email.

## Source metadata

Every customer-code PR includes exactly one `customer-changelog/v1` HTML comment in the PR body.

Internal work (refactors, tests, CI, infra, unreleased plumbing):

```html
<!-- customer-changelog/v1 {"releaseWorthy":false} -->
```

Artist-facing update:

```html
<!-- customer-changelog/v1 {"issueId":"JOV-7447","outcomeKey":"profile-release-preview-playback","audience":"artists","visibility":"public","releaseWorthy":true,"section":"Added","text":"Play release previews right on a profile: Tapping play starts inline playback when a preview exists.","availability":{"status":"ga","prerequisites":[]},"evidence":[{"url":"https://jov.ie/","contains":"Jovie"}]} -->
```

Developer / API / CLI / MCP update:

```html
<!-- customer-changelog/v1 {"issueId":"JOV-7448","outcomeKey":"public-profile-api-fields","audience":"developers","visibility":"public","releaseWorthy":true,"section":"Added","text":"Public profile responses include social links: GET /api/v1/{username} returns audience counts, websites, and social links.","availability":{"status":"ga","prerequisites":[]},"evidence":[{"url":"https://jov.ie/developers","contains":"Quickstart"}]} -->
```

- **Sections:** `Added`, `Changed`, `Fixed`, `Removed`.
- **`outcomeKey`:** Permanent repository-wide lowercase hyphenated ID. First publication binds `entryId`, `slug`, and `aliases`; later edits preserve those permalinks.
- **`availability`:** `{ "status": "ga" | "preview" | "limited", "prerequisites": string[] }`. `limited` requires explicit prerequisites.
- **`evidence`:** 1 to 3 read-only checks on `jov.ie` or `docs.jov.ie` proving the shipped change is live.
- **Optional `details`:** Up to 3 supporting bullets (max 240 chars each).
- **Optional `action`:** First-party destination `{ "label": string, "href": string }`.

## Headlines

Write `text` as `Headline: Lead.`:

- **Headline:** Sentence case, at most 60 characters, no trailing punctuation, names the outcome (never a product-area prefix like `Artist profiles: ...`).
- **Lead:** 1 to 2 complete sentences, at most 240 characters, starts with a capital letter, ends with punctuation, adds concrete detail instead of restating the headline.
- **Never ship:** Em or en dashes (`canon/VOICE.md`), issue IDs, PR numbers, vendor names, CI/deploy/staging terms, vague filler (`eligible`, `seamless`, `simply`), absolutes (`anytime`, `always`, `never`, `zero`), defensive phrasing (`no longer`, `finally`, `again`, `bug`), `, not a` contrasts, or first-person `we`/`our`.
- **Audience boundary:** Public API, OpenAPI, MCP, CLI, SDK, endpoint, webhook, and agent-tool copy must use `audience: "developers"`. It is rejected on `audience: "artists"` and filtered out of `/changelog` automatically.

### Examples

- **Good (artist):** `Play release previews right on a profile: Tapping play starts inline playback when a preview exists.`
- **Bad (artist):** `Artist profiles: the API endpoint bug no longer crashes after the last deploy.`
- **Good (developer):** `Public tools listed for AI agents: Creator lookup, profile creation, and feedback reporting are now discoverable in Jovie's public tool list.`
- **Bad (developer):** `Fixed Redis middleware refactor in apps/web/lib/api.ts (JOV-1234).`

## Deterministic publication pipeline

No runtime LLM judge runs in the publication path. Quality is enforced once, deterministically, with zero token cost:

1. **Source Validation (`scripts/changelog-source-guard.mjs`):** Validates marker schema, audience boundary, and writing rules on the PR.
2. **Production publication (`scripts/publish-daily-changelog.mjs`):** Verifies production deployment binding and readback evidence, inserts the daily digest in strict newest-date-first order in `CHANGELOG.md`, runs deterministic writing + audience rules (`changelogWritingProblems`), `@jovie/copy` (`lintDailyDigestStories`), and the editorial overlay check (`check-customer-changelog-editorial.mjs`).
3. **Runtime projection (`apps/web/lib/changelog-source.ts`):** Caches `CHANGELOG.md` per build SHA and memoizes parsed snapshots plus artist and developer projections in memory so `/changelog`, feeds, and `/developers` serve from O(1) memory reads.

Run the local deterministic check anytime:

```bash
node scripts/changelog-writing-check.mjs --calibrate
node scripts/changelog-writing-check.mjs --published --strict
node scripts/changelog-writing-check.mjs --published --audience developers --strict
node scripts/check-customer-changelog-editorial.mjs
```

## Editorial overlay

`apps/web/data/customer-changelog-editorial.json` lets maintainers refine a published entry's `headline`, `lead`, `audience` (`"artists"` or `"developers"`), `media`, or withdraw a stale entry (`"hide": true, "reason": "..."`) without rewriting historical receipts in `CHANGELOG.md`.

The publisher adds an overlay entry with `fallback: "sidebar-announcement"` for each new story in the same release PR. To show the product instead, replace `fallback` with `media` that points at a picture from `apps/web/scripts/capture-changelog-pictures.mjs`.

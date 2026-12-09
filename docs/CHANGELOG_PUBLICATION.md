# Customer changelog publication

Owner: Production Controller (transport), source PR writer (approved customer copy and path evidence). CHANGELOG.md is the authority for the public page, date permalinks, JSON/Atom feeds and What's New.
Subscriptions are unchanged; publishing a digest does not send email.

## Source metadata

Put this hidden block in the source PR body. Use a customer outcome, not a PR title or implementation description. Related PRs share an outcome key and identical copy; conflicting copy fails closed.
Internal work uses `<!-- customer-changelog/v1 {"releaseWorthy":false} -->`.
Source Validation requires an explicit decision for customer-code PRs created from 2026-10-03 UTC; older PRs retain their admission contract. Metadata-only repairs require rerunning Source Validation.

`outcomeKey` is the permanent, repository-wide customer-entry identity. It uses lowercase ASCII words separated by hyphens and is never reused for a different update. First publication persists `entryId`, `slug`, and `aliases` in the daily receipt; later copy edits, section moves, and source replays retain those values. Published fragments that predate this receipt shape live in `apps/web/data/customer-changelog-permalink-migrations.json`. Missing or colliding identity evidence fails closed instead of regenerating a fragment from current copy or position.

```html
<!-- customer-changelog/v1 {"issueId":"JOV-7447","outcomeKey":"profile-link-claim","audience":"public","visibility":"public","releaseWorthy":true,"section":"Added","text":"Choose your profile link: Start with a name on the homepage.","availability":{"status":"ga","prerequisites":[]},"evidence":[{"url":"https://jov.ie/","contains":"Claim"}]} -->
```

Sections: Added, Changed, Fixed, Removed. Public copy is at most 400 characters, without internal tooling or issue IDs, written as `Headline: explanation` (see Headlines).
Evidence uses bounded read-only checks on jov.ie or docs.jov.ie. Approve only claims the path actually proves; authenticated actions, payments and entitlements need their actual customer-path receipt, not marketing headlines.
Optional `details` (up to 3 claim-mapped bullets, each at most 240 customer-safe characters) explain what changed and why it matters beyond the one-line outcome.
Optional `action` (`{"label":"…","href":"…"}`, label at most 80 characters) gives the entry one next step. The destination must be an internal path or `https` on jov.ie/docs.jov.ie — a working example, setup, or help route a signed-out visitor can actually open. Unsafe or unverifiable destinations fail validation; omit `action` rather than linking a placeholder or the generic homepage.

## Headlines

Every entry leads with a short outcome headline. Write the marker `text` as `Headline: explanation`.

- Headline: what the customer can now do, sentence case, at most 60 characters, no trailing punctuation. Not a product-area label (`Artist profiles:`), not a PR title.
- Explanation: one or two full sentences that start with a capital letter.
- No internal words (PR, deploy, CI, flag, API, endpoint, regression, staging, issue ids, vendor names such as Redis or Sentry) and no apologetic phrasing (again, finally, was broken, no longer crashes, bug). Say what works now.

Good: `Play release previews on a profile: Tap play and the preview starts in place.` Bad: `Artist profiles: the footer bug no longer crashes after the last deploy.`

Source Validation lints this for release-worthy markers in PRs created from 2026-11-14 UTC (`customerNoteCopyProblems` in `scripts/lib/changelog-filter-rules.mjs`); the failure lists each line to fix. Older PRs keep the contract they were admitted under. `pnpm pr:open` runs the same lint before the PR exists.

### Writing eval

Two layers check what a customer reads, the headline and lead as `/changelog` renders them.

- Rules (`changelogWritingProblems` in `scripts/lib/changelog-filter-rules.mjs`, no model): no em or en dashes, no "no longer", no absolute claims (zero, anytime, always, never, any window, every creator), no vague words (eligible, seamless, simply), no ", not a" contrast, no "we" or "our", a lead of at most 240 characters and two sentences that adds to the headline. Source Validation applies them to release-worthy markers in PRs created from 2026-11-30 UTC, on top of the rules above.
- Judge (`scripts/lib/changelog-writing-judge.mjs`): one cheap model, the latest Flash GLM (family `zai:glm-flash`, read from the model map in `ops/registry/capacity.json`) on AI Gateway at temperature 0, scores outcome, clarity, concision, sentences, consistency, claim scope and tone from 1 to 10. Every score must reach 7. Claims of scale, speed, coverage or absence need support in the evidence it is shown; a contradicted claim scores 2. It catches what a rule cannot: fragments, a headline and lead that disagree, claims past what shipped.

The publisher runs both on every story before the release PR opens. A rule failure or a judge "revise" stops publication, writes `writing-eval.json` and files remediation. An unreachable judge (no token, or a gateway error such as exhausted credit) degrades instead of stopping customer updates: stories that pass the rules publish, the job warns, and the `production-monitor-customer-changelog-writing-judge` remediation is filed until a run reaches the judge again. To clear a "revise", reword the source PR's marker `text`; the next run reads it again. Auth is a Vercel OIDC token pulled with the job's existing Vercel token (`scripts/vercel-oidc-token.mjs`); no gateway key exists.

Calibration: `node scripts/changelog-writing-eval.mjs --calibrate` runs the corpus in `scripts/lib/__tests__/fixtures/changelog-writing-corpus.json` (corrected live entries that must pass, and planted defects that must fail, some only the judge can catch). The Changelog Writing Eval workflow runs it on any change to the eval and on dispatch; `--published` scores every entry the page shows today. LLM checks are never required PR checks.

Ship now: rules as a required source check, the judge at the publisher (about 3 calls a day, under $0.01). Re-evaluate when a good story is held twice in a month or a planted case slips in calibration. Then add a second judge from another family, or move the claim check to a stronger model.

### Editorial overlay

`apps/web/data/customer-changelog-editorial.json` is keyed by the permanent `entryId` and applied inside the projection, so `/changelog`, the feeds, date pages and What's New agree. It never changes what shipped; receipts stay the authority.

| Field | Use |
|---|---|
| `headline` | Outcome headline under the rule above. The approved explanation (or the whole approved sentence) becomes the lead. |
| `lead` | Replaces the lead only when the approved sentence is no longer true or reads as internal. |
| `media` | One visual: `{kind, src, alt}` with `src` under `/images/changelog/`. |
| `hide` + `reason` | Withdraws an entry whose claim is no longer true. Its permalinks resolve to "no longer published", never to another entry. |

Without an overlay headline the page falls back to the split; a bare area label is never promoted to a headline (the whole sentence is shown instead). `node scripts/check-customer-changelog-editorial.mjs` (run in Scripts CI by `scripts/lib/__tests__/changelog-source-guard.test.mjs`) fails when an overlay key is not a published `entryId`, a headline breaks the rule, or an entry from the newest 30 days of publication has neither a compliant split nor an overlay headline. The fix is one line in the overlay.

## Release path

`node scripts/publish-daily-changelog.mjs --marker <verified-marker.json> --output <temporary-directory>`
produces a reviewable plan and changelog. The successful main Production Verified job, controller run/attempt, fresh public build SHA and deployment ID must match. Every source merge must be an ancestor of that deployment.
The publisher checks public identity again after collection. Superseded generations defer; missing copy, failed paths and conflicting claims cannot publish.

`--write` requires a clean `release/daily-changelog-*` checkout.
The release PR changes only CHANGELOG.md and follows exact-head source CI, the native queue and Production Controller.
No CalVer, package version, tag, desktop release or alias is mutated. Implementation-branch restrictions remain.
The draft follows the same path as every other PR: Auto-Ready green-source undrafts it once every required check passes at the observed head, and Merge Queue Green Enroll admits it. The production publisher is not a second merge owner.

Because Auto-Ready green-source only undrafts a draft whose body carries a complete `jovie-writer-pr-proof/v1` receipt bound to the exact head and PR author (JOV-INV-022), the publisher attaches that receipt right after `gh pr create` with `scripts/attach-changelog-writer-proof.mjs` (JOV-10216). The Production Controller is the release PR's writer and its verified publication plan is the receipt's evidence, so the documented undraft path can complete without a manual click; the source CI, undraft conditions and queue admission are unchanged. Without the receipt the release PR could only be undrafted manually, which froze publication 2026-10-25..29 and again 2026-10-29..11-01.

At most three grouped outcomes per UTC date. Later changes append to that post, preserving copy, source/runtime provenance and whole-post dismissal. Overflow remains pending for the next date. Source IDs are persisted in receipts.
No-change/deferral plans are retained as workflow artifacts; validation failures fail the job.
Recovered work is dated when its path is verified, never its merge date. `--seed <file>` accepts reviewed `{number, note}` records for recovery without modifying historical PR bodies.

The customer archive, release detail, hero, and customer-entry feeds use the persisted slug. Alias anchors resolve to the same entry. If a receipted entry is withdrawn from public sections, its fragments resolve to an explicit unpublished tombstone and never to another update. Daily-post dismissal stays keyed to the existing date/version post identity.

## Catch-up mode

After a long gap, `publish-daily-changelog.mjs --catch-up` (workflow: repo variable `CHANGELOG_CATCH_UP=1` for one run) folds the backlog into one post of at most three area stories (Mac app, Sidebar and inbox, Profiles, releases and onboarding), each a lead outcome plus up to three bullets. Every line is an outcome's own approved copy mapped to its own claim; outcomes that do not fit stay deferred. Ongoing releases keep the three-outcomes-per-day cap. Catch-up never sends email.

## Stuck-publication guard and staleness alarm

The publisher uses `release/daily-changelog-rolling` and reuses any existing publisher-owned release PR. Once an unqueued head has had six hours for CI, the publisher regenerates from the latest merged receipt on main and updates that PR with a lease on its previous head. It attaches fresh origin and writer proof for the new head. Queued heads stay intact, and a new PR opens only when no release PR is open and the plan has entries to publish. `changelog-staleness` (Production Controller, after each Production Verified) files a `production-monitor-customer-changelog-stale` Summer signal when release-worthy changes have been live in production for over 24 hours with no entry, and resolves it when one lands. Customer surfaces list entries newest first regardless of where a post sits in CHANGELOG.md.

## Verification and cost

Scripts CI runs evaluator/publication tests with per-file floors: 85% lines, 75% branches, 82% functions.
Recovery scans at most 5,000 first-parent commits; PR reads batch 50/request; public sources have at most three checks. Normal collection starts at the last published deployment head. No service, database, cron or automatic email; the one model call is the writing judge above.
Adopt-first decision, 2026-10-02: extend the existing evaluator, parsers, verified artifact and release transport.
A separate service/store adds an authority without fixing the missing publisher. Ship now: approved copy and verified outcomes. Re-evaluate when PR writers cannot maintain metadata; then assess the existing governed factual-writing model route with measured evaluation proof.

## Customer archive and rollout evidence

The customer index, feeds, and What's New project only exact copy approved by a bound daily publication receipt. Historical engineering records keep their original source, dates, and permanent version pages, linked from the collapsed engineering-history index. Unreviewed technical bullets are not customer cards.

New public source metadata declares `availability: {status: "ga" | "preview" | "limited", prerequisites: string[]}`. Limited rollout requires explicit prerequisites. The publisher retains this declaration and its verified customer-path evidence; it does not infer GA from eligibility. Older receipts without a declaration remain explicitly `unverified`, with no GA claim. Public/internal and scope admission for new customer-code PRs begins October 3 UTC; existing PRs keep their admission rules.

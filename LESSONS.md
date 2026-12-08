# Lessons Learned — Jovie Codebase

Recurring mistakes and how to avoid them. Updated whenever a correction is made.
See [the self-improvement loop](.claude/rules/code-style.md#self-improvement-loop).

[LESSONS.guards.json](LESSONS.guards.json) links every lesson fingerprint (its exact
level-three heading) to a named regression test or scoped rule, with a reason and
a SHA-256 of the reviewed lesson. When adding or changing a lesson, review its
prevention and update that entry together. Do not refresh hashes without review.
The existing `scripts/invariants/validate.mjs` process emits a nonblocking
qualification audit of exhaustive coverage, reviewed text, local paths and exact
guard anchors. Fixed fixtures in `harness-contract.test.mjs` test the verifier.
A passing linkage receipt proves those references exist; it does not prove all linked tests ran or certify
runtime behavior. Scoped rules are policy guards, not automated regression tests.
No lesson is declared unable to recur in this inventory. H-EX-06 stays partial
until shadow-qualification and promotion receipts meet `canon/ENGINEERING.md`;
remaining policy-only fingerprints are listed in the linkage receipt and do not
prove executable prevention.

## Linkage audit — 2026-11-21 (RSI win #5)

Reviewed every level-three lesson heading and its guard rationale against the
current source. Promoted eight high-leverage policy-only fingerprints to named
executable tests (CTA routes, traction copy, Calvin identity, hover motion,
eyebrow caps, Doppler pin, migration journal allow, zero-test CI rejection) and
repaired the stale homepage H1 guard anchor. The companion inventory has no
exclusions, duplicate fingerprints, orphan entries, changed-unreviewed lesson
digests or missing guard anchors.

| Existing linkage receipt | Result |
| --- | --- |
| Fingerprints linked / total | 43 / 43 |
| Fingerprints with named test links | 33 |
| Fingerprints with scoped rules only | 10 |
| Test links / scoped-rule links | 48 / 22 |
| Cannot-recur dispositions / unlinked fingerprints | 0 / 0 |
| `ok` / findings | `true` / `[]` |

Counts are total guard links from `auditFeedbackLinkage()` (`testLinks` / `ruleLinks`), not unique `path#anchor` identities (the Self-Improvement Loop rule is linked from two fingerprints).

The existing `jovie.feedback-linkage-qualification/v1` receipt includes every
fingerprint, reviewed lesson digest, guard path, exact anchor, rationale and
guard-source digest. SHA-256 of `JSON.stringify(receipt.lessons)` for this review:
`4dde29f2c026136f52246d41eec3f1b578e36cc8a70221ff555e96e26938aae7`.

Prior audit (2026-10-21 / JOV-7355) recorded 39 / 39 linked with 18 policy-only.
This pass keeps that receipt historical and refreshes counts after the RSI
promotion batch.

Reproduce the full receipt and its digest from the repository root with the
pinned Node version:

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { auditFeedbackLinkage } from './scripts/invariants/feedback-linkage.mjs';
const receipt = auditFeedbackLinkage();
console.log(JSON.stringify(receipt, null, 2));
console.log(createHash('sha256').update(JSON.stringify(receipt.lessons)).digest('hex'));
assert.equal(receipt.ok, true, receipt.findings.join('\n'));
JS
```

This records source linkage; linked-test execution is separate evidence. The
10 remaining policy-only fingerprints stay listed in the full receipt. The
existing audit remains nonblocking, and this receipt does not renew H-EX-06.
Ship now: executable guards for the promoted batch. Re-evaluate when a lesson
or linked guard changes; then review that linkage and regenerate the receipt.

---

## Task routing

### Company execution blockers keep the same Linear owner

**Mistake:** A company publishing blocker led to a duplicate execution
handoff in a separate task system despite an existing Linear owner.

**Rule:** A blocked tool or runtime does not reclassify the work or transfer
ownership. Preserve the existing Linear issue, artifacts, blocker, and next
action. Follow the
[task routing contract](.claude/rules/linear.md#task-routing-and-blocked-handoffs)
before creating or dispatching another task.

## Sentry / Error Tracking

### `captureWarning(message, context)` files Linear as `Error: {json}`
**Mistake:** Passing a plain context object as `captureWarning`'s second argument JSON-stringifies it into `new Error(...)`. Sentry titles that bag `Error: {"source":"spotify_release_credit",...}` and autofix files a Linear issue per payload (JOV-5263, same class as JOV-5242 / Upstash JSON bags).

**Rule:** Expected bounds, retries, and health warnings belong in `logger` or a returned receipt — not Sentry. Real warnings use `captureWarning(message, error | undefined, context)`. A plain object without `error`/`message` is context. Add a drop/test for any bag that already filed Linear.

---

## Auth / Env

### OAuth provider buttons use a code allowlist, not NEXT_PUBLIC kill-switches
**Mistake:** Gating Apple/Google buttons on `NEXT_PUBLIC_CLERK_OAUTH_*_ENABLED` (first via dynamic `process.env[key]`, then via static `process.env.NEXT_PUBLIC_*` lookups) emptied production sign-in even when Vercel env vars were set (PR #8458, #8497). The hardcode allowlist (PR #8499) fixed it.

**Rule:** Keep `isOAuthProviderEnabled` as a hardcoded allowlist in `apps/web/lib/auth/oauth-providers.ts`. Never reintroduce env-var gates for auth-provider UI. Other `NEXT_PUBLIC_*` flags remain valid when accessed statically; dynamic bracket access never inlines. Turbo already hashes `NEXT_PUBLIC_*` on the build task — the framework path is fine; the control plane for OAuth enablement is code review. See `docs/auth/next-public-oauth-flags.md` (JOV-2131).

---

## DSP / Provider Keys

### YouTube vs YouTube Music are distinct ProviderKeys
**Mistake:** `youtube` and `youtube_music` were conflated — `youtube` was labeled "YouTube Music" and used the circle icon. This caused the wrong icon/name to display and prevented proper deep-linking to YouTube Music.

**Rule:** `youtube` = the main YouTube platform (play-button icon, `youtube.com` domain). `youtube_music` = YouTube Music streaming service (circle/music icon, `music.youtube.com` domain). They must be separate entries in ALL of: `ProviderKey` union, `DSP_LOGO_CONFIG`, `DSP_CONFIGS`, `PROVIDER_DOMAINS`, `PROVIDER_TO_DSP`, `GLOBAL_PLATFORM_POPULARITY`, `PROVIDER_PLATFORM_MAP`.

**Files to update when adding a new DSP:** `lib/discography/types.ts`, `components/atoms/DspLogo.tsx`, `lib/dsp.ts`, `lib/profile-dsps.ts`, `lib/discography/provider-domains.ts`, `components/organisms/release-sidebar/ReleaseDspLinks.tsx`, `lib/discography/config.ts`, `components/demo/mock-release-data.ts`, `constants/app.ts`, `components/atoms/ProviderIcon.tsx`.

---

## Testing

### Sidebar footer identity is one group, not two rows (JOV-5272)

**Mistake:** Public Profile (with the creator URL) and the UserButton creator identity were adjacent top-level sidebar footer controls. That split one semantic identity across two visual and focus boundaries, duplicated chrome, and made collapsed/narrow states read as two unrelated icon rows.

**Rule:** Active creator identity and Public Profile access live in exactly one footer identity group (`SidebarIdentityGroup`). Keep both actions as siblings — never nest a link inside the account trigger. The group owns hover, focus-visible, selected, spacing, and border. Do not restore a standalone Public Profile row. The deliberate-red `SidebarIdentitySplitLayoutFixture` is the regression shape; production must not match it.

---

### Layout-stability guards must model semantic ownership, not ban all reflow

**Mistake:** The FAQ stability repair reserved every answer's full height and hid closed text with visibility/opacity. CLS stayed quiet, but every accordion row looked expanded because the source guard treated all geometry change as a defect.

**Rule:** Prevent unexpected or system-initiated instability. An explicit disclosure may change geometry when the result is direct, local, deterministic, and confined to its declared flow. Closed panels must have no footprint. Pair CLS checks, which exclude shifts shortly after qualifying input, with source and bounding-box guards that prove state ownership.

### Route-level ordering tests must cover the real transaction entry point

**Mistake:** Avatar theme extraction was moved outside one onboarding transaction, but the dashboard profile PUT path still performed retried image download and Sharp work inside `withDbSessionTx`.

**Rule:** For external work adjacent to a database transaction, test the production route's exact event order. Authentication and external derivation must finish before transaction entry, and the transaction helper must accept only the precomputed value.

### Repeated review comments must become durable guardrails

**Mistake:** PR review findings about the same agent failure class were fixed one PR at a time, then the next agent repeated the pattern because no test, rule, doc, or skill changed.

**Rule:** When CodeRabbit, Greptile, Sentry, or a human reviewer catches a valid agent-caused issue, ask whether the same mistake can recur. Repeated patterns should produce the narrowest durable guard: a focused test for deterministic logic, a scoped `.claude/rules/*` rule for repo policy, a `LESSONS.md` entry for cross-cutting mistakes, or a gstack skill-template update for workflow behavior. Do not log every weekly finding here; only add lessons when the root cause repeats.

### Windows setup must use Git Bash, not the WSL launcher

**Mistake:** In a Windows PowerShell automation shell, `bash ./scripts/setup.sh` resolved to `C:\Windows\System32\bash.exe`, the WSL launcher. WSL was denied in the sandbox, so setup looked broken even though Git for Windows Bash was installed and worked.

**Rule:** On Windows PowerShell, run `.\scripts\setup.ps1`. The wrapper locates Git for Windows Bash directly and avoids the WSL launcher. Setup should also verify `gh auth status` so PR automation failures are caught before `/train` tries to update branches.

### Staging auth must never fall back to production Clerk keys

**Mistake:** Staging auth routes were allowed to resolve production Clerk keys when `CLERK_PUBLISHABLE_KEY_STAGING` / `CLERK_SECRET_KEY_STAGING` were missing at runtime. That produced `500`s on `staging.jov.ie/signin` and `staging.jov.ie/signup` while `main` kept passing earlier checks.

**Rule (reviewed 2026-10-01):** This incident is historical: Clerk is retired. Follow `.claude/rules/auth.md` for Better Auth and active-host configuration. Never restore Clerk imports or environment variables to implement this old remediation. Environment isolation remains relevant; retirement is not evidence that all staging-auth failures are impossible.

### Stale test mocks after UI removal
**Mistake:** Tests for `ClaimHandleForm` were asserting behavior for a "suggestions" UI that had been removed from the component. Tests failed with cryptic errors rather than cleanly.

**Rule:** When removing a UI feature, immediately search for and delete any tests that assert that feature's behavior. Don't leave stale tests that will fail CI later.

### Mock return types must match full hook return type
**Mistake:** `vi.mock('@/components/organisms/profile-shell/useProfileShell', ...)` was missing `modeLinks` and `socialLinks` fields. `ProfileShell.tsx` called `.map()` on these at runtime, causing crashes.

**Rule:** When mocking a custom hook, destructure the hook's return type and ensure ALL fields are present in the mock — especially arrays (use `[]` as default). Partial mocks that omit array fields will crash on `.map()` / `.filter()` calls.


### Local auth bypass must stay host-stable

**Mistake:** Local perf auth bootstrap assumed the test-auth bypass was broken when `/api/dev/test-auth/enter` redirected a `127.0.0.1` request to `localhost`. The bypass cookies were host-only, so the redirected `/app` request arrived signed out and bounced to `/signin`.

**Rule:** For local authenticated testing, keep test-auth redirects app-relative so bypass cookies survive on the original loopback host. When debugging local auth, verify whether the failure is a host mismatch (`localhost` vs `127.0.0.1`) before blaming Better Auth or missing test users.

### Next cache invalidation must stay Node-safe in shared test helpers

**Mistake:** `invalidateTestUserCaches()` called `revalidateTag()` during `seedTestData()`, which also runs from `tests/global-setup.ts` in plain Node. That path has no Next static generation store, so E2E seeding crashed before tests even started.

**Rule:** In helpers shared between route handlers and Playwright/global setup scripts, treat `revalidateTag()` and `revalidatePath()` as request-context-dependent. Catch only the specific `static generation store missing` invariant for plain Node entrypoints and rethrow any other cache invalidation error.

---

## Marketing Pages

### A page change goes through one page contract, not a wall of locks
**Mistake:** Replacing the homepage meant editing about 25 test files: per-component source-string locks, a role-invariant fixture, a stale redesign contract, grammar locks pinned to a retired "Find me" action, and section inventories that each re-declared the same page. The YouTube-MVP draft touched 50 files for a three-section page. Several of these locks asserted off-flag code that no visitor ever saw.

**Rule:** Bind a marketing page through its typed records (recipe, route manifest, copy modules, offer truth). Test it with one rendered contract that reads those records, like `homepage-contract.test.tsx`: manifest order, one h1, one primary action, offer-truth prices, registry media and tokenized CSS. Do not add per-component source-string locks or literals that duplicate the records.

### Marketing plan prices come only from offer truth
**Mistake:** The artist-profile homepage brief asked for the $12 offer before it existed in `lib/billing/offer-truth.ts`. Typing "$12/mo" into page copy would have sold a price that billing does not charge. The offer is now published in offer truth; marketing reads it from that owner.

**Rule:** Render plan prices through `MarketingOfferSummary` or `getPublicPriceClaim`, never as literals. Publish a new offer in offer truth first; marketing pages pick it up from there. `offer-price-source-guard` blocks recurring-price literals in marketing source.

### Marketing pages share one spine and one type ramp
**Mistake:** The homepage hero and the sections below it used two gutter definitions (24px against 20px at 390px). Three marketing type ramps also coexisted: `ap-shell-*`, the retired `marketing-*-linear` classes, and the unused `--ds-marketing-*` tokens. Each new page drifted a few pixels and re-declared sizes locally.

**Rule:** Frame sections with `ArtistProfileSectionShell` and put any hero on `.ap-section-container`, so there is one width and one gutter. Set type with `.marketing-type-display`, `.marketing-type-section` and `.marketing-type-lede`. Do not add page-local gutters, widths or font-size clamps.

### Two-line display clamps must not crop descenders
**Mistake:** The shared two-line H1 clamp capped the block size at exactly `2lh` with `line-height: 1.06`, so the "y" in "every" was cropped on every marketing H1 with a descender on its last line. Hidden-line checks did not notice because no line was hidden.

**Rule:** Clamped headings reserve descender room (`padding-block-end` inside the cap). The route DOM detector reports `clipped-heading` for hidden lines or cropped glyph ink, using browser Range and Canvas metrics to distinguish ink from overflowing font boxes.

### Never link to `/claim` from CTAs
**Mistake:** PricingSection CTAs linked to `/claim` which 404s. The correct signup route is `/signup`.

**Rule:** Marketing CTAs always link to `/signup` (not `/claim`, `/register`, or `/waitlist`). `/claim` is the artist profile claim flow (different intent).

### Marketing traction copy must be factual
**Mistake:** Homepage marketing copy claimed artist adoption counts that were not true (`500+` and `47+ artists already on Jovie`).

**Rule:** Never invent or estimate adoption metrics in marketing copy. If the current number is not verified, use qualitative launch-stage language instead of a hard count.

### CSS cache corruption after git worktree switches
**Mistake:** Switching branches or running `git stash`/`pop` while the dev server is running corrupts the Turbopack CSS cache. Tokens appear to render wrong values even though source CSS is correct.

**Fix:** `rm -rf apps/web/.next` then restart the dev server. Always stop the dev server before stash/checkout operations.

### Tim White homepage identity must come from one canonical source

**Mistake:** Homepage demos mixed old local Tim White images with a different blob-hosted avatar and used the wrong Spotify artist identifier in mock links.

**Rule:** If the homepage uses Tim White, use a single canonical source for founder identity data across all homepage demos and mocks. Do not guess or hardcode alternate photos. Use `TIM_WHITE_PROFILE` from `apps/web/lib/tim-white.ts` and its canonical `TIM_WHITE_SPOTIFY_ID` from `apps/web/lib/spotify/blacklist.ts`; sibling homepage references must be updated together. The former `4u` value was truncated and must not be copied.

### Calvin Harris demo content must avoid founder-name collisions

**Mistake:** A Calvin Harris demo release used `Blessings featuring Clementine Douglas` while the release landing demo also credited Tim White as producer. That mixed the real founder identity with an unrelated Tim White/Clementine/Calvin song context and made the demo look unsafe.

**Rule:** Calvin Harris fixtures must not contain `Blessings`, Clementine Douglas, or any Tim White credit. Use current public Calvin material and the internal Calvin demo persona for Calvin demo screens, and add a regression test whenever this identity boundary is corrected.

### Human feedback about visual slop must become a repo rule immediately

**Mistake:** A human explicitly rejected eyebrow labels and extra marketing chrome multiple times, but the next revision still reintroduced eyebrows, separators, and wrapper cards because the correction was treated as local taste feedback instead of a persistent rule.

**Rule:** When a human calls out visual slop in marketing UI, convert that correction into a shared repo rule immediately. Do not rely on remembering the preference for one file. If the correction is "remove eyebrows," "remove cards," or "stop adding extra copy," update the shared guidance and then delete the source of that pattern from the shared components and copy contracts.

### Premium homepage heroes cannot hide proof below the fold
**Mistake:** The homepage refit treated the hero like a self-contained `100vh` card and then stacked the trust strip underneath it, which made the first screen feel empty and pushed the proof band out of the opening composition.

**Rule:** On premium marketing homepages, the first viewport must read as one poster-like composition. Do not use a full-height hero shell that forces the first proof element below the fold, and do not solve premium art direction with inset hero cards or extra chrome.

---

## Email Personalization

### Outbound greetings must fail safe instead of guessing names

**Mistake:** Claim-invite emails tried to personalize the greeting from arbitrary creator strings. That risks obvious bad mail-merge output like `timwhite!`, `tim<3!`, emoji names, or smashed-together handles, which makes the outreach feel fake immediately.

**Rule:** Only personalize outbound greetings when the source clearly looks like a conventional two-word human name. If there is any doubt, use a generic opener instead. When tightening one risky email template, audit sibling templates that interpolate the same creator/user fields and apply the same guard there too.

---

## Tailwind v4 / Design Tokens

### CSS variables in `:root` don't auto-register as Tailwind utilities
**Mistake:** Adding `--color-*` vars to `:root` in `design-system.css` and expecting them to work as `bg-*` / `text-*` utilities.

**Rule:** Tailwind v4 utilities MUST be declared in `@theme` or `@theme inline` blocks in `globals.css`. Variables in `:root` are CSS-only; they don't generate utility classes automatically.

### Shell canvas and card surfaces must stay separate
**Mistake:** A dark-shell cleanup changed tokens, but some task/preview routes still rendered bordered cards and even full table routes directly on `bg-(--linear-app-content-surface)`. That made cards blend into the canvas and left task pages looking like one flat rectangle.

**Rule:** In the app shell, `bg-(--linear-app-content-surface)` is shell chrome/canvas only. Shared cards and panels use `bg-surface-1`, recessed wells use `bg-surface-0`, and table/workspace routes must wrap primary content in `PageShell` plus `LINEAR_SURFACE.contentContainer`.

### AI-generated UI defaults drift toward all-caps and border-heavy layouts
**Mistake:** Agents produced generic AI-looking product UI with uppercase eyebrow labels, long explanatory copy, and bordered cards used as the main hierarchy device. The result felt cheap and off-brand instead of Linear-inspired and premium.

**Rule:** For Jovie product UI, default to small type, normal Title Case labels, restrained emphasis, and minimal chrome. Do not use uppercase labels or extra borders as the default way to make something feel designed. Solve hierarchy with spacing, typography, and surface contrast first.

### Hover polish must stay visual, not positional

**Mistake:** Auth polish reintroduced lift-on-hover motion for CTAs and Clerk buttons. The UI looked more like generic template chrome than a controlled Jovie surface, and the layout appeared to jump for no product reason.

**Rule:** Default hover feedback to background, border, text-color, opacity, or shadow changes. Do not use translate/scale hover motion on product, auth, or marketing surfaces unless the motion is directly tied to spatial manipulation.

---

## Git Workflow

### Windsurf IDE silently reverts external file edits
**Mistake:** Edits made by Claude Code (via `Edit` tool) to files open in Windsurf were silently reverted by the IDE's auto-save behavior.

**Rule:** Before editing a file that may be open in another editor, close it in that editor first. Use `git diff` after edits to verify changes persisted. If edits are reverted, write the file atomically with `python3` open/write/close instead of incremental edits.

---

## CI / Build

### Implementation PRs must not edit CHANGELOG.md (JOV-5378)
**Mistake:** 26 open PRs edited `CHANGELOG.md`; Unreleased notes collided in native ALLGREEN merge groups; fallback PR #16485 recreated the artifact after #16484 already queued the fix.

**Rule:** Do not add or edit `CHANGELOG.md` on implementation PRs. Admission (`scripts/lib/pre-land-changelog.mjs` + `scripts/version-fanout-guard.mjs`) rejects the diff. A user-visible change earns exactly one What's New bullet after land/runtime proof. Linear is SoR.

### Desktop release handoff is Linear/PR evidence, not CHANGELOG.md
**Mistake:** After #16490 banned pre-land `CHANGELOG.md` edits, `desktop-release-guard` still treated a changelog note as the DMG trigger. Feature desktop PRs then failed `ci-fast` unless they broke the version-fanout guard.

**Rule:** Desktop source changes pass without `CHANGELOG.md` or `VERSION`. Those files are pre-land release artifacts and fail closed. Explicit `desktop-release.yml` maintenance remains admissible. The post-land publisher owns What's New, VERSION, and the next DMG. Recorded handoff evidence does not override the pre-land CHANGELOG ban.

### Local Doppler commands must pin `jovie-web/dev`
**Mistake:** Local commands were run as bare `doppler run -- ...`, which depends on ambient Doppler scope. In fresh worktrees that can fail with "You must specify a config" even though the repo always expects the `jovie-web/dev` local setup.

**Rule:** For local development, testing, and agent commands that need secrets, use `doppler run --project jovie-web --config dev -- <command>`. `scripts/setup.sh` and printed examples should use the same explicit form.

### New generated Drizzle migrations must be allowed to update `_journal.json`
**Mistake:** The root migration rule and file-protection hook treated any `_journal.json` edit as forbidden, even though the repo's migration scripts require a new migration to append the journal and add a snapshot.

**Rule:** Existing migration SQL and snapshot files are immutable once they exist on the base branch. New generated migration artifacts are allowed to add one new SQL file, one new snapshot, and the corresponding `_journal.json` entry.

### `pnpm vitest --run --changed` exits 0 with no test files
**Situation:** A changed-test selector can execute zero tests; its exit status depends on the runner configuration. A successful exit without executed tests is not a passing test receipt.

**Rule:** Record zero tests as no execution evidence. For executable changes, run the relevant repository/CI selector and report actual test counts and coverage. Documentation-only changes may justify no tests; never describe unexecuted tests as implicitly passing.

### `/claim` route gating in sentry route-detector
**Situation:** `lib/sentry/route-detector.ts` references `/claim` as a known public route for Sentry performance tracking. This is intentional — the route exists for artist profile claiming. Don't confuse this with marketing CTAs that should link to `/signup`.

### Optional promo fixtures must not break public CI lanes
**Mistake:** `tests/seed-test-data.ts` treated a missing `promo_downloads` relation as fatal even in shared CI lanes like Lighthouse that only need the core public surfaces. If that optional table was absent, the seed step failed before any page audit ran.

**Rule:** For public-route, Lighthouse, and a11y CI seeding, optional fixtures should warn and skip when their dedicated relation is missing. Only required schema should abort the seed.

### Playwright route-audit manifests must not crash at import time
**Mistake:** `axe-audit.spec.ts` resolved public surface manifests at module load. Any env or manifest error then failed the entire file with an opaque import-time crash, which made CI triage much harder.

**Rule:** In Playwright route-audit specs, catch manifest/env resolution at load time and rethrow it through an always-registered test or other explicit failure path. `beforeAll` is not enough if manifest failure can leave the file with zero generated tests.

### Preview bypasses must not reopen production health routes
**Mistake:** `/api/health/auth` allowed the test-bypass probe path whenever the bypass resolver returned a user, even on deployments running with `NODE_ENV=production`. Because preview-host trust was derived from request headers, that reopened a sensitive debug route if the bypass flag ever leaked into production.

**Rule:** Health/debug endpoints that support CI preview probes must hard-block when `VERCEL_ENV=production`, regardless of bypass flags, cookies, or request headers. Preview-only bypasses are acceptable; production bypasses are not.

### Protected deployment evidence must be one fail-closed boundary
**Mistake:** Production and staging duplicated a Vercel bypass exchange in shell, while preview and release workflows exposed secrets and runtime values in process arguments. Exact-deployment probes assumed every target was `production`, searched only the newest deployment page, and accepted status-only page evidence. A 200 not-found profile, a 204 critical route, a duplicate same-SHA deployment, or a partially propagated READY record could therefore look healthy. Static auth liveness/configuration stood in for the actual provider UI and Better Auth catch-all, independently named auth secrets could be mixed, an interrupted marker upload could suppress same-SHA recovery forever, and workflow jobs carried credentials/permissions they did not need. Separate Lighthouse validation and upload also left a same-UID mutable, symlink-following artifact gap.

**Rule:** All protected Vercel probes use `apps/web/scripts/vercel-protected-origin.cjs`. Read protection and CLI secrets only from process environment; never put `--token` or `--env KEY=value` on argv. Require the caller to choose `preview` or `production`, bind the exact URL and deployment ID through deadline-bounded pagination, retry only missing/known-transient evidence, fail immediately on present contradictions, verify the full commit through a host-only cookie, and require semantic HTTP-200 content. After exact staging alias ownership, click both real provider buttons and prove their Better Auth catch-all POST plus external navigation and callback URI; `/api/auth/ok` is not runtime auth proof. Select one complete named auth credential pair and derive auth status from the completed test result. Runtime cookies must be masked and included in artifact scans. Browser routes must be awaited before navigation. Lighthouse validation owns upload from one hash-sealed mode-0400 isolated copy, re-proves source and isolated file identity after the same-UID child, and rejects symlinks, FIFOs, directories, and mutation. Grant OIDC/attestation only to a dedicated no-checkout, no-secret attestation job; secret-bearing checkout/deploy jobs must never receive it. Disable persisted credentials on every checkout, and accept a production marker only with completed-success controller and verification evidence; consume the single SHA-bound interrupted-marker recovery lease before mutation.

## RSI AI-slop prevention (pre-merge)

### Intentional stream and paint waits are AI slop
**Mistake:** Agents insert `smoothStream({ delayInMs })`, `await new Promise(r => setTimeout(...))`, or similar sleeps on the success / first-readable-paint path because demos look “paced.” Production tip carried `delayInMs: 15` (JOV-3525); a claimed `delayInMs: 5` was not present at tip (AI SDK default is 10ms) and must stay unverifiable.

**Rule:** No artificial waits on the response or first-paint path. Documented bounded retry, backoff, and debounce off the success path are allowed. Verify first readable paint and full output, not headers. Encode hits as ASR-042 / RF-0003; do not treat skipped evidence as PASS (ASR-046).

### Prefetch keys must match the consumer key and shape
**Mistake:** Nav hover warmed `queryKeys.audience.members(profileId)` while the Audience table reads an infinite query keyed with sort/direction/segments/view; Identity (`/app/presence`) warmed `dspEnrichment.presence` while the route mounts ProfilesWorkspace. Dead warms burned the request budget and left the click cold. A “fixed” Audience infinite warm still lost to SSR: the route awaits the first page, and hover cache can block newer SSR `initialData`.

**Rule:** Warm queries must use the same TanStack key and request params the destination reads — or do not warm. Stock/SSR-only wins ties. Do not keep or invent a hover warm without a matched authenticated hover→navigate A/B proving faster first usable rows, no request-budget regression, and correct freshness when SSR is newer. Keep request builders with the real consumer; do not extract a second module for a deleted hover path. Never speculatively render a route that can write. ASR-043 / RF-0004.

### Optional or stale data must not become zero or a period spike
**Mistake:** Missing counts coerced with `?? 0`, lifetime totals shown as period spikes, and refresh clearing prior valid rows so the UI flickers empty or invents a surge.

**Rule:** Keep prior valid values during refresh (`keepPreviousData` / equivalent). Skipped counts stay null. Period metrics stay period-scoped. Test stale, failure, and recovery. ASR-044 / RF-0005.

### Shared UI contracts beat per-screen patches
**Mistake:** One-off screen fixes for popover detachment, hover focus rings, nested radius clipping, drawer-resize reordering columns, or composer focus activating Attach — then the next surface regresses.

**Rule:** Encode on shared primitives and browser fixtures. Keyboard focus rings only; nested radius = outer − padding; drawer resize ≠ reorder animation; composer focus ≠ Attach. ASR-045 / RF-0006.

### Skipped or unverifiable evidence is never PASS
**Mistake:** Treating skipped fixtures, missing browser runs, or unverifiable claims as green so slop merges.

**Rule:** Aggregate pass requires every mandatory item verified with empty residual. Unverifiable holds closure (`outcome-residual-policy.mjs`). ASR-046 / RF-0007.

## Marketing copy guardrails

### Banned names stay out of marketing and homepage surfaces (JOV-8603)

**Mistake:** Marketing pages, homepage code, copy modules, and metadata have picked up real people's names that are not the product story. `Daniel Kang` and `Haruki` are the names this guard locks out.

**Rule:** Those names fail the build when they appear in marketing routes, homepage and marketing components, marketing content, copy modules, or schema metadata. The check is blocking and the current tree is clean. Scraping and profile-import code are outside this scan.

### Marketing copy and metadata ban niche-music framing and link-in-bio wording (JOV-8606)

**Mistake:** Shared marketing copy and JSON-LD still describe Jovie as a link-in-bio or a musician-only product. Homepage schema ships `Jovie Link in Bio` (JOV-8565).

**Rule:** Marketing copy, content, and metadata/JSON-LD are scanned for `link in bio` / `Link in Bio` (including hyphenated wording) and niche-music framing (`niche-music`, `for musicians`, `musician-first`, `music creators`, `music-only`). Warn mode keeps the current hits in a committed baseline, fails new keys, and rewrites the baseline when the live set shrinks. Import slugs, file paths, legal docs, and investor docs are not violations.

### Marketing components source user-facing copy from the copy module (JOV-8607)

**Mistake:** Marketing components paste user-facing sentences into JSX, so headlines drift away from the copy module.

**Rule:** User-facing JSX text and `aria-label`, `alt`, `title`, and `placeholder` literals in homepage, marketing, and site components are a warn ratchet. New strings fail, and a smaller set tightens the baseline. The live homepage H1 stays `Be found. Be understood.` and is rendered from `HOMEPAGE_IDENTITY_COPY.hero.headline`.

## External test boundaries

### External tests start with mocked transports (JOV-17064)

**Mistake:** Testing guidance required real MusicFetch enrichment in integration/E2E coverage, contradicting the hermetic CI contract and inviting paid calls in PR lanes.

**Rule:** Write PR/merge-queue tests with injected transports or provider client stubs and recorded fixtures. Put real calls in explicit T2 live contracts; review each new live host or secret against the test-network allowlist (config/test-network-allowlist.json, lands with JOV-17063) with an owner and cap. Load `.claude/rules/mocking.md` before writing the test. This scoped rule is prevention guidance; sibling network and secret guards supply runtime enforcement.

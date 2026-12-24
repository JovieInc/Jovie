---
spec: platform-banner-exports
status: draft
linear: JOV-17324
bottleneck: unknown, measure first (candidate rung 3, first value)
loop_version: 1
reviews:
  product: 0
  design: 0
  benchmark: 0
  architecture: 0
  adversarial: pending
prediction:
  metric: share of artists with an approved banner who download at least one platform export within 7 days
  baseline: none, no banner flow exists today (read 2026-12-24)
  target: set after the first 20 synthetic-board reviews
  measure_by: 2027-02-15
outcome: pending
---

# Platform banners from one identity-preserving master

The artist picks an approved photo of themself. Jovie extends it into one
ultra-wide master and crops that master into Spotify, YouTube, X and Jovie
versions, keeping every number tied to a platform source. The artist previews
and approves each version, then downloads it. Jovie publishes nothing, connects
to no provider, and never claims a platform accepted an image.

This spec is separate from the desktop circular-avatar and banner fallback in
[JOV-17937](https://linear.app/jovie/issue/JOV-17937). That issue owns the
profile layout. This spec only defines the asset the layout could show.

## 1. Problem and evidence

Artists keep one face across Spotify, YouTube, X and their Jovie page, but each
header has a different shape and crop. Resizing one photo into each slot either
stretches the face or puts it under the platform's UI. Today Jovie has no
banner flow at all: `creator_profiles` has `avatar_url` and no header field.

- direct: Tim, 2026-12-24, on [JOV-17324](https://linear.app/jovie/issue/JOV-17324): "help the artist generate one identity-preserving ultra-wide banner and export platform-specific Spotify, YouTube, X/Twitter and Jovie versions, with verified current platform safe areas, dimensions, file formats and device crops."
- direct: [JOV-1979](https://linear.app/jovie/issue/JOV-1979), the profile hero image squished on the artist header. Stretching a face is a known defect here.
- external: platform help pages, read 2026-12-24, in the table in section 6.
- reasoned: a 16:9 master holds every target at one scale, but YouTube shows the full 16:9 canvas on TV and only the centred safe area on phones. So the face centre has to sit on the master's vertical centre line, or the YouTube export fails. The synthetic board below hit exactly this on its first run.

## 2. Who and the job

An artist who manages their own profiles, setting up or refreshing their look
for a release. The job: "make my header look like me, sized correctly on every
platform, without opening Photoshop."

## 3. Requirements and acceptance examples

- R1: Only approved source media of the artist (a Library photo the artist kept, or their current avatar) can seed a master. Nothing generated stands in for the person.
- R2: The face is never stretched. Every export is one crop of the master at one scale for both axes.
- R3: Each export keeps the whole face inside that platform's face-safe zone, out from under platform UI, and visible in every device crop that is listed.
- R4: Every dimension, size limit, format and crop carries a basis (`official`, `observed` or `proposed`) and a source URL when official.
- R5: Extending the background uses the White Space "extend" action, and its identity refusal applies. If identity can't be kept, Jovie refuses instead of guessing.
- R6: The artist approves each export before download. There is no automatic publishing, no provider upload, and no "accepted by Spotify" claim.
- R7: There is no spend without approval. Generation runs only through an approved lane under an existing budget.

- AE1 (R2): Given a 5120 x 2880 master, when exports are planned, then each crop's aspect ratio matches its export within 0.2% and the face keeps its own aspect ratio.
- AE2 (R3): Given a face near the left edge, when the X export is planned, then it reports `face-outside-safe-area` and `face-under-platform-ui`.
- AE3 (R3): Given a face too large for the YouTube safe area, then the YouTube plan reports `face-outside-safe-area`.
- AE4 (R3): Given a master smaller than a target's export, then that plan reports `upscale-required`.
- AE5 (R4): Every target that claims an official number cites a source, and every export format is one the platform accepts.
- AE6 (R5): Given an ambiguous-identity source, the retouch gate returns `IDENTITY_GUARDRAIL_REFUSAL` and no master is produced.
- AE7 (R6): No export path calls a platform API, and the approve step stores the approval before a download link appears.

## 4. Options considered

1. **Do nothing.** Artists keep resizing by hand. Costs nothing, but it repeats the JOV-1979 defect on every platform. Effort none.
2. **Generate each platform banner separately.** One model call per platform. This costs four times the generation and gives four chances to drift the face, so identity can differ across platforms. Effort M.
3. **One master, deterministic crops (chosen).** One identity-gated extend call makes one master. Pure code crops it per platform and checks it against the spec table. Effort M.

Option 3 wins because identity risk and spend happen once, and every platform rule becomes a unit-tested number instead of a prompt.

## 5. Competitive benchmark

| Product | How they solve it | Source (read on date) | Where we beat or trail |
| --- | --- | --- | --- |
| Canva | Template-based YouTube banner maker, plus Magic Studio AI tools such as Magic Grab to reposition or resize a subject | https://www.canva.com/create/youtube-banners/, 2026-12-24 | It trails Canva on template range. It leads on one face across platforms and safe areas tied to sources. The page states no identity or safe-area check. |
| Spotify artist image guidelines | Publishes the minimum header size, file limits and content rules, Spotify only | https://support.spotify.com/us/artists/article/artist-image-guidelines/, 2026-12-24 | Spotify publishes no safe area, so ours stays proposed until a client capture confirms it |

## 6. Design

### Platform specs, checked against official pages on 2026-12-24

| Target | Export | Official minimum | Max size | Formats | Face-safe zone | Device crops | Basis notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Spotify artist header | 2660 x 1140 JPEG | 2660 x 1140 (official) | 20 MB (official) | JPEG, PNG, GIF (official) | centre 1330 x 684 from y 114 (proposed) | none published | Spotify publishes no safe area. Name and follow controls cover the lower-left on mobile (observed). No text, ads, busy backgrounds or release promotion (official). |
| YouTube channel banner | 2560 x 1440 JPEG | 2048 x 1152, 16:9 (official) | 6 MB (official) | not listed by YouTube; JPEG and PNG work (observed) | 1544 x 423 centred, scaled from the official 1235 x 338 at 2048 x 1152 | TV full canvas (observed), desktop full-width strip (observed), mobile safe area (official) | Text and logos stay inside the safe area (official). |
| X header photo | 1500 x 500 JPEG | none stated | not stated for headers; 2 MB chosen to match the profile-photo limit (proposed) | JPG, PNG, GIF; no animated GIF (official) | centre 750 x 380 inside the crop band (proposed) | 60 px top and bottom can be cropped (official) | Avatar covers about x 30-255, y 275-500 on desktop (observed). |
| Jovie profile header | 2800 x 1200 JPEG | none | 4 MB (proposed) | JPEG, PNG (proposed) | centre 1400 x 780 from y 120 (proposed) | set by JOV-17937 | Same 7:3 as Spotify, so one approval covers both. The slot doesn't exist yet. |
| Jovie share image | 1200 x 630 JPEG | matches `OG_SIZE` | 1 MB (proposed) | JPEG, PNG (proposed) | centre 630 x 630 square (proposed) | none | Serving belongs to [JOV-17188](https://linear.app/jovie/issue/JOV-17188). |

Sources: [Spotify artist image guidelines](https://support.spotify.com/us/artists/article/artist-image-guidelines/),
[YouTube: manage your channel branding](https://support.google.com/youtube/answer/10456525),
[X: customize your profile](https://help.x.com/en/managing-your-account/how-to-customize-your-profile),
[X: profile photo upload help](https://help.x.com/en/managing-your-account/common-issues-when-uploading-profile-photo).
The machine-readable table is `apps/web/lib/profile-banner-exports.ts`. That file is the single source; this table mirrors it.

### Master

- Aspect 16:9. The smallest size that needs no upscale for any target is 2800 x 1575 (`minimumMasterSize(16 / 9)`). Aim for 5120 x 2880.
- The face centre sits on the horizontal centre and near the vertical centre. YouTube can't shift its crop on a 16:9 master, so the face must fall inside the centred 1544 x 423 safe area scaled to the master.
- Background is extended outward from the source photo. The face region of the source is never regenerated.

### Flow and states

1. **Pick source.** Kept Library photos and the current avatar. Empty: "Add a photo of you to Library first", which links to the working Library upload.
2. **Extend.** One White Space `extend` call, behind the existing entitlement daily budget. Loading shows the source photo. If the identity gate refuses, its message shows and no master is kept. If the provider is unavailable, a typed error with retry shows.
3. **Review board.** Master plus five exports with the zone overlays (as in the synthetic board). Any plan with an issue shows the issue and blocks approval of that export until the master is redone.
4. **Approve.** Approval is per export, and the approval is recorded first.
5. **Download.** Per export, or a zip. There is no "publish to Spotify" control (no dead ends).

### Synthetic review board

Rendered from `planBannerExports` with a synthetic figure: no real person, no model call. It is attached to JOV-17324. The first render placed the face high on the master, and the YouTube plan failed with `face-outside-safe-area` and `face-cropped-on-device`. Centring it fixed both, which is the master rule above.

## 7. Architecture

Shape A (chosen): one pure module, `apps/web/lib/profile-banner-exports.ts`, holds the spec table and the crop planner. A later server step does the work in order: read the approved source, call the retouch `extend` executor once, run face detection to get a face box, call `planBannerExports`, and extract and resize with `sharp`. The planner has no I/O, so it is unit-tested end to end.

Shape B: put the per-platform crop math inside the retouch executor. This was rejected because it mixes a provider call with deterministic layout, and the spec table would then live behind a server-only import.

Red-flag check: the spec table is the one place each number lives (no hand-synced list; the doc mirrors it). Generation stays in the existing retouch lane, so there is no new media route in `docs/design-system/MEDIA_GENERATION.md`. Identity refusal stays owned by `lib/services/retouching/identity-rules.ts`.

### Existing capability and owners

| Capability | Where | Owner | Reuse here |
| --- | --- | --- | --- |
| Background extend with identity refusal | `apps/web/lib/services/retouching` (White Space, `extend` action, `gateRetouchIdentity`) | Web, Design System Consolidation lane rules | The only generation step |
| Approved artist photos | `library_photos` and `library_photo_verdicts` (`keep` verdicts) | Library captain | Source picker |
| Locked people and reference shots | `apps/web/lib/kits` (min 4, max 8 references) | Web | Not used. Kits casts virtual models, not the artist |
| Channel identity pack and portrait QA | `.agents/skills/youtube-thumbnail-growth` | Presence and YouTube lane | Review checklist for skin and identity drift |
| Media routing and art gate | `docs/design-system/MEDIA_GENERATION.md`, `scripts/vision/art-evaluator.mjs` | Design System Consolidation (JOV-13852) | Provenance sidecar pattern |
| Share image size | `apps/web/lib/share/og-image-metadata.ts` (`OG_SIZE`) | Profiles | Jovie share target |
| Profile header slot | not built | Profiles, [JOV-17937](https://linear.app/jovie/issue/JOV-17937) | Jovie header target |

## 8. Done contract

- AE1 to AE5: `pnpm --filter @jovie/web exec vitest run lib/profile-banner-exports.test.ts`
- AE6: `pnpm --filter @jovie/web exec vitest run lib/services/retouching/style.test.ts`, plus a new executor case when the extend step is wired.
- AE7: a route test asserting that the download is gated on a stored approval and that no platform API module is imported, added with the flow.
- Spec bar: `pnpm spec:check`

### Approval gates (stay with Tim)

- Any real generation: the extend call bills Gateway credit. It runs only under the existing retouch daily budget and after Tim's yes on spend.
- Any real artist's face in a test or review board: use test accounts only, with the artist's consent on record.
- Any provider connection or upload: out of scope.

## 9. Prediction and kill rule

Metric, baseline, target and date match the frontmatter. Kill rule: by
2027-02-15, if under 20% of artists who approve a master download any export,
stop at the review board and fold the crop planner into the avatar flow.

## 10. Review log

- product: the scope excludes publishing and provider claims (Tim's direction). Changed the spec.
- design: on a 16:9 master the face has to be vertically centred, found by the synthetic board. Changed the spec.

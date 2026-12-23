# Design Learning Ledger

The source ledger is `design-learning-ledger.jsonl`. It extends the existing
Design Lab taste-memory domain without turning the unversioned
`agentos/memory/design-taste.md` projection into authority.

Lifecycle: `captured -> classified -> corroborated -> conflict-checked ->
proposed -> accepted|rejected -> enforced|expired`.

- A single correction cannot rewrite canon unless the founder uses explicit
  global language such as `canonical`, `always`, or `ban`.
- Other candidates require corroboration on two independent surfaces or an
  explicit approval receipt.
- An LLM may review a candidate, but cannot accept it. Preserve provider,
  model/version, prompt digest, verdict, calibration version, and score.
- Conflict checking binds the candidate to `DESIGN.md` and registry digests.
- Accepted rules update the correct authority, executable lint/evals/tests, and
  relevant agent/Pen prompt packets in one source change.
- Rejections and false positives remain append-only negative examples.
- Replacements require `supersedesEntryId`; rollback never erases history.

## Capture (every founder note, automatically)

Founder design feedback is captured, never left in a comment or a chat.
`node scripts/anti-slop/capture.mjs add --quote "<Tim's words>" --ref <where>`
adds the quote to the registry rule it restates
([anti-slop-rules.json](./anti-slop-rules.json) `source.quotes`, which
corroborates that rule) or appends a `captured` row here with a suggested tier.
`capture.mjs list` shows captured notes that are not rules yet.

`node scripts/anti-slop/run.mjs validate` (every PR) fails when a quoted note
such as `(Tim, 2026-11-29: "...")` sits in homepage or marketing source
without being captured. Every registry rule carries a `tier`: principle
(human), guardrail (vision judge or agent constraint), lint (static check) or
invariant (rendered Playwright check), and rules after ASR-048 carry the
founder's own words in `source.quote`.

Screenshot references are evidence pointers, not embedded binaries. If before
or after evidence was not captured, the entry must say so and cannot claim
visual proof. Pen receipts establish Pen state only; they never establish source
identity or propagation alone.

## From Tim's note to the next audit

**Intake:** Append one bullet under **New notes** below: date, surface, what
to keep or change (and an example if useful). Only include public-safe
product direction. No JSON, rule ID, ticket or verdict required. This is the
human entry point to the existing learning ledger, not a second backlog.
It is for steering future work, not approving today's release.

### New notes

- Dec 9, 2026 · Smart links and profile listening: use the shared provider
  selector and one primary action, not stacked provider buttons. Release and
  track pages center the action in the approved Pen reel. The action follows
  the chosen service. With one service, show just the action; with no provider
  choice, leave the existing consent or destination alone.
- Dec 23, 2026 · Every product screen: use the least interface the job needs, so
  people stay in flow and face fewer decisions. Show only what the current
  decision needs; a screen never exists just to be full of data. One set of
  table primitives and one inbox pattern everywhere. Extends
  [taste sheet](TASTE.md) rules 2, 3 and 25 and the
  [subtraction principle](DETAILS.md#subtraction-principle).
- Dec 23, 2026 · Tasks: one proper table with sticky separator headers, not
  separate lists. `UnifiedTable` and `GroupedTableBody` already own this. Make
  the Add button a quiet plus.
- Dec 23, 2026 · Tasks with an item open: the table can compact to the left, with
  the item beside it in two panes. Alternative: double-click opens it full. Open
  conflict: taste sheet rule 16 and [shell IA](shell-ia.md) say the right panel
  floats and never narrows the route. This needs a founder call.
- Dec 23, 2026 · Inbox: make the list column a little more compact, almost an
  extension of the sidebar, then one canvas. The two sides should not carry equal
  weight; the open item leads.
- Dec 23, 2026 · Media controls, picking photos: put Keep and Pass side by side on
  the right. Give the main content area visible rounded corners; its edge is too
  subtle now. Compact the sync status, with three stacked service icons and
  "+11 more" in place of "All 14 services".
- Dec 23, 2026 · Profile and About: do not let album art drive the layout. It
  clashes with the palette, and covers are never tinted (rule 21). Work without
  music needs a layout too. Let people hide a photo or a single song.
- Dec 23, 2026 · About with almost nothing filled in: undecided, it looks a little
  odd. The Spotify element makes it look like a Spotify page.
- Dec 23, 2026 · Action buttons for watchable media, such as on a link page: say
  "Watch", not "Play", so the verb names the media. The global media player can
  say "Play".

<!-- Append public-safe product notes here. The encoding PR removes each bullet
     after linking its original commit and line to the ledger or existing ASR. -->

### Encoding and re-audit

1. Verify the author and original context. Use `capture.mjs add --dry-run`
   first; a word match is not agreement. Use `--candidate` for an exception,
   contradiction or ambiguous match; `--rule ASR-nnn` only for a restatement.
   Link the note's source commit and line to the existing ASR or ledger
   candidate. Capture only public-safe product direction in git;
   private verdicts and frames stay in the [taste library](TASTE_LIBRARY.md).
   A local correction stays local unless it meets the lifecycle rules above.
2. At the owning source, prefer a lint, type, shared component or token
   constraint. Otherwise write a behavioral test or rendered invariant. If
   neither can distinguish the cases, use dated canon and matched fail/pass
   examples, not a regex for “looks better.” Follow
   [review-findings encoding](REVIEW_FINDINGS_ENCODING.md). Keep one genuine
   failure and one legitimate counterexample; run both through the real check.
3. Run the guard across **all consumers in its declared scope**, not just the
   diff or fixtures. Fix the source in a small PR. For large debt, deduplicate
   in Linear by rule and owner. On the encoding PR or repair issue record
   rule, exact SHA, command, scope/exclusions, counts before/after, false
   positives, and repair links. A failed or empty scan is not a clean result.
4. The post-main **Taste guardrail re-audit** workflow wakes the same worker
   when rule inputs change without a note. Use the run's *before → head*
   range to identify changed guards, including replacements/removals. Repeat
   step 3 at the exact revision, using each guard's owning runner (never eval
   commands from registry text). Add any new guard owner to the workflow's
   path filter in its encoding PR. Replays reuse the same issue/PR and SHA
   receipt; a receipt-only change isn't a new rule.

**Shadow first.** A taste judgment never blocks merge or release, and a new
pattern starts as an advisory finding. For subjective calls use actual
matched renders in the existing certification packet: one UI journey and one
marketing placement first, exact visible defect and highest-impact fix,
revise, rerender and independently review. Promote only a calibrated,
deterministic check in a separate reviewed change scoped to the affected
surface. Never change unrelated correctness, accessibility or release gates.

The first two re-audits reuse **ASR-005** (the dated type-floor contract)
and **ASR-051** (the founder's two-ended separator). Their cited sources stay
in the registry. `node scripts/design-frontend-skill-check.mjs --marketing-css
--json` scans all in-scope stylesheets for literal undersized text and the
shared footer's hard hairlines. The command reports its denominator; exit 0
means clean, 1 means findings, 2 means the scan failed. The matching red/pass
examples live in `scripts/design-frontend-skill-check.test.mjs`.

## Public profile observations

- A profile overflow dialog with ordinary action buttons must not announce an ARIA
  menu. The [viewport sweep](../../apps/web/tests/e2e/profile/viewport-sweep.spec.ts)
  reproduces the old role mismatch and verifies the named group, Tab order,
  activation, and Escape focus return across compact and desktop layouts with
  both motion preferences. This records a profile-specific check, not a new
  global rule.

## Logo normalization ownership

- Math/API: `packages/ui/media/logo-normalization.ts`
- Per-asset authority: `apps/web/data/design/logo-assets.json`
- Web renderer: `apps/web/components/media/NormalizedLogoAsset.tsx`
- Alpha measurement/QA: `scripts/logo-asset-normalization.mjs`
- Agent prompt: `.agents/skills/gstack/design-canonical/SKILL.md.tmpl`

The current smallest slice moves the canonical Trust Logo Bar onto this shared
API and measures the raster asset deterministically. The registry already holds
the full five-asset batch, so later press-kit, flyer, artist-profile, and manager
sheet consumers can adopt it without copying crop or scale corrections.

## Marketing design rules (2026-12-05)

Founder-global standing rules: `concise-marketing-copy`, `apple-neutral-color`,
`homepage-h1-canonical`, plus the
`one-accent-per-section` corollary. Agent calls still below the corroboration
bar (stage `conflict-checked`): `text-contrast`,
`neutral-grey-tokens` (no token change until Tim confirms taste).

- Code guards: `apps/web/tests/unit/marketing/design-rules-guards.test.ts`
  (CI lane `marketing-design-rules`; registry rules ASR-054 to ASR-057). No grid
  scan here: ASR-049 (`no-grid-lines.test.ts`) already owns it, and
  truthful screenshots stay with ASR-052. The chromatic-fill scan is zero-tolerance because main is
  clean; per-item accents are a shrink-only baseline
  (`per-item-accent.baseline.json`). Copy budgets: H1/H2 72 chars, H3 120,
  eyebrow 28, over every `apps/web/data/*Copy.ts` record.
- Pen guard: paste `scripts/design/pen-marketing-lint.js` into the pen.dev MCP
  `execute` tool after `globalThis.ROOT = '<frame id>';`. It prints heading/eyebrow
  line overflows, text contrast against the nearest solid ancestor fill,
  chromatic fills over 24x24, more than one accent hue per top-level section,
  and grid lattices. Tests: `node --test scripts/design/pen-marketing-lint.test.mjs`.

Amendment (Tim, 2026-12-05): `apple-neutral-color` welcomes hints of colour
rather than draining to grey; the rule is unchanged (accent as lines, edges,
dots or glows, one hue per section). The ledger is append-only, so the statement
row stays and this note carries the clarification. The magenta closing section
is kept; closing fields on other pages must be a blue or purple variant of the
same pattern (`closing-field-variants`, Pen lint only until the registry lands).

Later 2026-12-05 rows: `cinematic-aspect-ratios` (enforced, ratcheted; frameless
fade bands exempt), `header-dims-at-rest` (accepted: header does not dim yet),
`closing-field-variants` (accepted), and agent candidates `header-lockup`,
`header-single-centre-line`, `no-repeated-closing-copy`.

Rows `brand-name-casing` (hard rule: written "Jovie", never all-caps or lower-case;
code tokens exempt) and `color-focal-point` (one subtle colour focal point per section, sets
of like items exempt, photos graded; supersedes the accent parts of
`apple-neutral-color` and `one-accent-per-section`) were added the same day. The
locked Pen library `Jovie Design Studio - canonical.lib.pen` holds 49 all-caps
brand-name strings that its owner must fix.

Header and bento rows (2026-12-05): `header-wordmark-canonical` and
`header-o-opens-motion` are accepted, not enforced (the JovieWordmark component
and its timing constants are not on this branch; the header still uses the Logo
atoms). They supersede the `header-lockup` A/B/C proposal. Agent candidates:
`lockup-optical-proportions`, `bento-card-anatomy`, `no-repeated-headlines`
(extends `no-repeated-closing-copy`; two repeats grandfathered in the test) and
`rows-and-columns-share-gap`.

Rows `header-one-band` (accepted; header lacks the wordmark) and
`spacing-system` (Pen lint: spacing scale, 96px content edge, 128/160 section
rhythm, background-overlap check) were added last. Founder promotion of
`lockup-optical-proportions` (24px wordmark in the 64px bar) is not yet a row:
append-only supersession needs the Tim look receipt.

North star (2026-12-05): row `north-star` holds Tim's wording verbatim and is
the first criterion above every rule here; `docs/design-system/DETAILS.md` carries the paraphrase.
Amendment to `color-focal-point` (Tim 05:38Z): a bento or feature card set is a
set of like things, so each card may carry its own subtle electric accent
(cyan, blue, indigo, violet, magenta family) as edge light, bloom, halo and rim
only, never fills or text, objects stay neutral chrome. Raycast-leaning anatomy
for `bento-card-anatomy`: 1px accent top-edge light (60% width, fading ends),
soft accent bloom above, accent-tinted halo behind the object, mono index tag
with accent dot top-left. The Pen lint's focal-point check counts a set of 3+
like siblings once, which already covers this. Candidates `hanging-markers`
and `content-edge-containment` follow.

Corrections (2026-12-05): accent colours must come from the existing accent pack
and the "Color & Accent Discipline" rules in `.claude/rules/ui.md`; the rows here
only add focal-point and never-repeat limits on top. The photo-harmonizing part
of `color-focal-point` applies to editorial, background and brand photography
only; album art, release artwork, merch and artist photos are exempt under the
founder-locked "Do not fuck with art" rule (2026-08-13), pending founder
confirmation of this reading. The north star also carries: "cinematic feel
throughout", "it must exude cool", "without trying at all" (effortless cool,
cinematic on every section). `.claude/rules/ui.md` Locked Marketing Geometry now
records the 24px wordmark and 18px header pill supersession. Rows
`hero-truthful-library` and `pen-canvas-single-writer` (concurrent Pen writer
rewrote the homepage H1) were added.

Open conflict (brand retro, 2026-12-05): a 2026-11-03 memory note allowed the
music line on `/`, but `.claude/rules/ui.md` and the invariants require an
ICP-agnostic homepage. The repo invariant wins; `homepage-h1-canonical` holds
the locked line. Color token values are untouched here (neutral greys and
secondary text await founder calls); colour convergence belongs to the
ziawi-color-sot registry and the `--mk-*` tokens, not this change. Rows
`marketing-light-only-accents` and `rendered-reference-before-landed` record the
checkable retro additions as candidates.

Latest founder inputs (2026-12-05, Pen-side, not yet code): section rhythm is
now 192px ink to ink between sections ("generous whitespace in sections. let
them breathe please."), text to visual 96, text elements 24/32, inside frames
64, mobile 128 and 64; this supersedes the 128/160 values the Pen lint checks, so
update `SCALE`/rhythm in `scripts/design/pen-marketing-lint.js` when the
`--mk-section-gap` token (12rem) lands. The logo band uses marks at 50% opacity
in tertiary grey with a caption whose count is derived from the DSP registry
(`apps/web/lib/dsp-registry.ts`), never hard-coded. Signup is open
(`PUBLIC_SIGNUP_CLOSED=false`), so the "Public sign-up is open" card is truthful.
Design swarm routing (Tim): Opus 5.5 for art direction, critique, taste and
composition; OpenAI/Codex or cheap fast models for implementation; mechanical
tasks never on Opus.

Homepage H1 (Tim, 2026-12-05): the line is now "Make your work easy to find.",
replacing "Control how the world sees you." The `homepage-h1-canonical` row keeps
its original wording (append-only); the guard test reads the locked constant in
`correction-guards.ts` instead of pinning a string, so the copy change lands in
one place. The Pen lint checks the new line.

## People in generated media (2026-12-05)

- ASR-066 · Tim White: “clothes should always look like they were freshly steamed.”
- ASR-067 · Tim White’s puddle-jumping example pairs the same build, pose and
  clothing fit. Give each person a distinct build and standout feature.
- ASR-068 · Tim White’s foreground foot direction: “show the sleek hood, not
  the back of the car.” The door-frame heel at head depth is a passing case.

Source: [JOV-16667](https://linear.app/jovie/issue/JOV-16667).

## Creator Home (2026-12-10)

- **Put the creator’s next action before product research.** Home renders the
  optional survey after creator work in visual and keyboard order. Its first
  setup action uses the same outstanding profile step as the sidebar; a
  public social link does not count as a music platform. This is a local Home
  invariant, not a new global taste rule. Source: #28783 (`9bd7be0f9b`), where
  `useHomeSetup.ts` reads `profileCompletion.steps` (the earlier
  `connectedDSPs.length > 0` test counted any generic link, because
  `getCanonicalProfileDSPs` keeps every non-DSP link) and
  `OpportunityInboxPageClient.tsx` renders the survey after the creator
  sections. Matched renders live in the captain-product JOVI-172 report,
  outside this repository; regression: `OpportunityInboxPageClient.setup.test.tsx`
  (admitted, activated, complete and recently dismissed states).

## Blank public start (2026-12-10)

- **Blank public `/start` only — [JOVI-169 item 6](drive://captain-product/reports/JOVI-169.md):**
  Keep progress in the toolbar and put the single task heading, input, and
  secondary starter examples in one named group, in that reading order.
  Recheck the group through keyboard focus and text scaling, not just its
  appearance at rest. This does not set a layout rule for restored drafts,
  conversations, profile reveals, or shared chat.

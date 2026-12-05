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
bar (stage `conflict-checked`): `hero-art-greyscale`, `text-contrast`,
`neutral-grey-tokens` (no token change until Tim confirms taste).

- Code guards: `apps/web/tests/unit/marketing/design-rules-guards.test.ts`
  (CI lane `marketing-design-rules`; registry rules ASR-054 to ASR-057). No grid
  scan here: ASR-049 (`no-grid-lines.test.ts`) already owns it, and
  truthful screenshots stay with ASR-052. The chromatic-fill scan is zero-tolerance because main is
  clean; per-item accents are a shrink-only baseline
  (`per-item-accent.baseline.json`). Copy budgets: H1/H2 72 chars, H3 120,
  eyebrow 28, over every `apps/web/data/*Copy.ts` record.
- Pen guard: paste `scripts/design/pen-marketing-lint.js` into the pen.dev MCP
  `execute` tool after `const ROOT = '<frame id>';`. It prints heading/eyebrow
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

Rows `brand-name-casing` (hard rule: "Jovie", never JOVIE or jovie; code tokens
exempt) and `color-focal-point` (one subtle colour focal point per section, sets
of like items exempt, photos graded; supersedes the accent parts of
`apple-neutral-color` and `one-accent-per-section`) were added the same day. The
locked Pen library `Jovie Design Studio - canonical.lib.pen` holds 49 all-caps
JOVIE strings that its owner must fix.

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
the first criterion above every rule here; `DESIGN.md` carries the paraphrase.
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

Imagery rules (2026-12-05, all `accepted`, generation-recipe or judge-rubric
items that still need building): editorial photography lives on editorial pages
only and the homepage leads with a truthful product capture
(`editorial-product-separation`); depth layering and focus alignment
(`image-depth-layering`, `image-focus-alignment`); black matte grounds, natural
skin, women or no people (`imagery-ground-black`, `imagery-natural-skin`,
`imagery-no-men`); tone, alive moments, styling, casting, wardrobe harmony,
setting balance and subtlety (`editorial-*`); hard bans (`no-pantyhose`,
`imagery-hard-bans`); and the subtractive retouch gate (`subtractive-retouch`).
Editorial plates may use warm golden-hour light as their single hue; product
shots and UI accents stay on the accent pack. Place, brand and photographer
names are mood references only. A cloud thread is building the art-direction
bible; dedupe against it when it lands, keeping the stricter rule and founder
quotes. "Gym bros" is unresolved with Tim, so no men exception is encoded.

Imagery rejects now live in one place, `docs/marketing/ART_DIRECTION_BIBLE.md` (hard rules 14 to 22 added: daylight-matched lamps, hue-masked grade, skin balance, contrast rule, shot scale, no high-waisted pants, brands as mood only, the 2.40:1 editorial band and the reject checklist). Ledger rows point there; `editorial-imagery-doc.test.ts` asserts the terms.

Homepage H1 (Tim, 2026-12-05): the line is now "Make your work easy to find.",
replacing "Control how the world sees you." The `homepage-h1-canonical` row keeps
its original wording (append-only); the guard test reads the locked constant in
`correction-guards.ts` instead of pinning a string, so the copy change lands in
one place. The Pen lint checks the new line.

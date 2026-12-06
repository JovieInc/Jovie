# Design references

The reference corpus (JOV-6040 store, JOV-7081 system): real-world design we
learn from, the art directions we steer by, and the guard that keeps us from
copying either.

- `corpus.json`: `jovie.design-reference-corpus/v1`. Each reference has
  provenance (URL, capture time, method), retrieval tags (`surfaces`, `mood`,
  `technique`, `palette`, `motion`) and a 256-bit perceptual hash.
- `directions/*.json`: `jovie.art-direction/v1` briefs. Each one names its
  references, extracts principles (light, composition, type, motion, color),
  maps them onto Jovie tokens and art canon, and lists anti-goals. At most one
  `active` direction per surface; `proposed` boards wait for a pick.
- `scout-seeds.json`: the curated sites the on-demand scout captures.

Pixels never enter git or a shipped bundle. Captures live in
`~/.cache/jovie/design-refs` (override with `DESIGN_REFS_CACHE`) and can be
re-captured from the stored URL. References are inspiration only: never ship
a third-party asset, layout, image, copy or mark.

## Use it

Every design task starts with the references and direction for its surface:

```bash
pnpm --filter web design-refs pull --surface homepage            # prompt block
pnpm --filter web design-refs pull --surface golden-path --json  # + image paths
```

Add a reference from a URL (Playwright fold capture, or a direct image fetch)
or from a screenshot file:

```bash
pnpm --filter web design-refs add https://example.com --surface homepage \
  --mood cinematic --technique dark-glass,glow --summary "Why it is good"
pnpm --filter web design-refs add ~/Desktop/shot.png --surface profile --variable hero
```

Intake honours robots.txt (failing closed when it cannot be read), refuses
hosts whose terms forbid scraping (save those by hand and add the file),
refuses bot challenges, and hides consent overlays rather than answering them.
New references land as `proposed`; founder decisions use the JOV-6040
`recordFounderReferenceDecision` path. Retrieval ranks direction references,
then certified, then proposed. Rejected references are never retrieved, but
the anti-copy guard still checks them.

Check work against the corpus (exit 1 on a near-copy):

```bash
pnpm --filter web design-refs guard path/to/screenshot.png
```

The marketing factory's visual review runs the same guard before any judge
and adds the surface's active direction to the judge rubric.

Scout (about 10 new references, ranked by novelty × seed weight; a
known site only re-enters when its fold changed enough to be a redesign):

```bash
pnpm --filter web design-refs scout --limit 10 [--dry]
pnpm --filter web design-refs directions
```

On-demand intake covers all six surfaces and attempts desktop 1440 and
mobile 390 in dark mode. The dry run lists seed coverage without opening a
browser. Live intake requires `DESIGN_REFS_CACHE` to point at an existing
persistent volume outside the checkout. Mount that same volume for subsequent
intake and `pull` invocations. Captures are stored there by SHA-256, and
`corpus.json` holds the relative filename and hash. Live intake reports a
failure when any requested surface has fewer than eight verified captures.
Only one writer should use a corpus checkout at a time.

Intake has no clock trigger. Its cap is 64 browser capture attempts per run
and $0 in estimated spend, with zero model calls. The cap lives in
`intake-config.json`.

```bash
pnpm --filter web design-refs intake --dry
DESIGN_REFS_CACHE=/mnt/design-refs pnpm --filter web design-refs intake
DESIGN_REFS_CACHE=/mnt/design-refs pnpm --filter web design-refs intake --surface homepage
```

## Component boards

`boards.json` defines six component boards, with Pen name filters, Figma
node IDs and discovery pages, catalog screenshots, and candidate reference
URLs. Candidate URLs require capture-policy and visual review before use.

With the screenshot catalog’s Git LFS images present, generate a preview into
a new directory outside the checkout:

```bash
node scripts/design/ref-boards.mjs "$(mktemp -d)/boards"
node --test scripts/design/ref-boards.test.mjs
```

The preview creates six PNGs and `ref-boards.json`, with each image's source
and artifact-relative path. The catalog preview fills the Code column. The
Pen, Figma, and Refs columns show when no images were supplied.

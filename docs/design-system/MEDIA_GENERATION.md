<!--
spec-version: 1.0.0
doc-freshness: docs/design-system/MEDIA_GENERATION.md
linear: JOV-13852
-->
# Media generation — inventory, owner, routing

**Owner:** Design System Consolidation (Linear project P-JOV-41 / JOV-13852).
**Machine inventory:** [`media-generation-routes.json`](./media-generation-routes.json)
**Check:** `node scripts/design/media-generation-routes-check.mjs`

This is the single routing doc for image / video / shader / gen paths. New
generation work must land under an existing lane below (or extend the JSON +
this doc in the same PR). Do not invent a parallel entry point.

Policy specs stay where they are: marketing look in
[`docs/marketing/IMAGERY.md`](../marketing/IMAGERY.md); product album-art
contract in [`docs/album-art-generation.md`](../album-art-generation.md).
Runtime motion/shaders (not pixel gen) stay in
[`.claude/skills/design-system/guides/motion.md`](../../.claude/skills/design-system/guides/motion.md).
Reusable media RSI operating contract (coordinate with homepage owner; no
paid/prod gen from the brief alone):
[`MEDIA_RSI_CONTRACT.md`](./MEDIA_RSI_CONTRACT.md).

## Routing table

| Intent | Lane id | Canonical entry | Status |
|---|---|---|---|
| Marketing plates / generated backgrounds | `marketing-media` | `apps/web/scripts/marketing-media/generate-image.ts` | **canonical** |
| Marketing factory orchestration | `marketing-factory` | `apps/web/scripts/marketing-factory/providers.ts` | consumer of `marketing-media` |
| Merch print graphics | `merch-graphic` | `apps/web/lib/merch/graphic-engine.ts` | **canonical** (product) |
| Album-art backgrounds | `album-art` | `apps/web/lib/services/album-art/provider-xai.ts` | **canonical** (product) |
| Editorial and social photographs, and retouching real photos | `editorial-images` | `.claude/skills/editorial-images/SKILL.md` | **canonical** (skill) |
| YouTube thumbnail challengers | `youtube-thumbnail` | `.claude/skills/youtube-thumbnail-growth/SKILL.md` | **canonical** (skill) |
| Agent UI mockups (gstack design binary) | `gstack-design` | `.agents/skills/gstack/design/src/generate.ts` | tooling only — never product/marketing SoT |
| Homepage hero WebGL field | `hero-light-shader` | `apps/web/components/homepage/hero-light/hero-light-gl.ts` | runtime shader (exception receipt); not image gen |
| Figma MCP shaders / generative plugins | `figma-bridge` | Figma MCP (`create_shader` / plugins) | optional bridge only; never publishable SoT |
| Merch quality / alpha spikes | `merch-spike` | `apps/web/scripts/merch-*-spike.ts` | **aliased →** `merch-graphic` (throwaway) |

## Lane notes

### `marketing-media` (canonical marketing gen)

- Adapter interface: `image-adapter.ts`. Providers: `fal-image-adapter.ts`,
  `codex-image-adapter.ts`; capture (not gen): `capture-adapter.ts`.
- Pipeline owns provenance + art gate (`generate-image.ts` →
  `scripts/vision/art-evaluator.mjs`) and the
  `media-export-seam.ts` export contract.
- Recipes / roles: `apps/web/data/marketing/mediaRecipes.ts`,
  `modelRoles.ts` (`image-gen`, `video-gen`). Video today is
  `hyperframes/composition` (local), not a second image stack.
- Factory (`marketing-factory/providers.ts`) must call this lane; do not
  add a third adapter tree beside `marketing-media/`.

#### Chloe editorial stills

Run one slot at a time with approved, local style reference stills. The command
requires existing Gateway credit and access to the Claude Code subscription.

```sh
doppler run --project jovie-web --config dev -- \
  env NODE_OPTIONS=--conditions=react-server pnpm --filter @jovie/web exec tsx scripts/marketing-media/cinematic-stills.ts \
  --slot rehearsal --out /tmp/chloe-rehearsal --ref /path/to/approved-reference.png \
  --use-gateway-credit
```

The recipe also defines `before-the-set`. Use a new output directory for each
batch. FLUX 3.1 fast generates up to eight 16:9 drafts with the scene palette
and supplied references. The pipeline crops the frames to exact 2.40:1 and
runs the existing aspect and chroma gate. `shortlist.json` contains the
candidate scores and Opus reviews for the three highest-ranked passes. Tim's
taste call uses the shortlisted images that pass Opus. The command exits
nonzero if the batch is incomplete or fewer than three images pass review.

### `merch-graphic` / `album-art` (product)

- Both use AI SDK `generateImage` via the Vercel AI Gateway
  (`apps/web/lib/ai/sdk.ts`). Merch roster lives in `graphic-engine.ts`;
  album-art model + Sharp overlay in `docs/album-art-generation.md`.
- Spikes under `apps/web/scripts/merch-*-spike.ts` are throwaway proofs —
  route new merch gen through `graphic-engine.ts`.

### `gstack-design` / `figma-bridge` / `hero-light-shader`

- gstack `design` binary = agent mockup CLI (OpenAI image tool). Not a
  product or marketing generator; do not wire app features through it.
- Figma MCP shaders/plugins = scratch/export only (code owns tokens per `DESIGN.md`; Pen is optional reps).
- Hero-light WebGL is a documented runtime exception, not a gen pipeline.

## People and wardrobe

Apply ASR-066 through ASR-068 whenever a brief can put people or clothing in a
frame. Clothes should look freshly steamed, with natural drape, rolls and soft
folds. Exclude closet creases, storage fold lines and unironed wrinkle patterns.

Include the people already cast in the shot and the existing character set in
the brief. Keep returning identities consistent. Give each clearly adult
person a distinct build, proportions, posture, clothing fit and standout
feature. Give each person equal styling attention and follow platform rules.

For foreground bare feet clearly closer to the lens than the head, pose the
foot elongated so the top leads and the flat sole turns away. Shoes are fine.
A heel or curled toes seen from behind at roughly head depth are fine.

## Storage

Prefer Cloudflare R2 for Project-owned object storage (Project preference).
Album-art candidates today use `@vercel/blob`
(`apps/web/lib/services/album-art/storage.ts`) — candidate follow-up
JOV-13875; do not add new Vercel Blob stores for design-system media.

## How to add a path

1. Prefer extending an existing lane.
2. Update `media-generation-routes.json` + this doc in the same PR.
3. Run `node scripts/design/media-generation-routes-check.mjs`.
4. Point any temporary script at the canonical entry in its header comment.

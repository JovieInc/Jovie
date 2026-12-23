/**
 * Kit shot live smoke (JOV-17676). Spends real Gateway credit, capped at $1
 * for the whole run, so it never runs in CI.
 *
 *   doppler run --project jovie-web --config dev -- \
 *     pnpm --filter @jovie/web exec tsx \
 *     --import ./tests/eval/promptfoo/server-only-preload.mjs \
 *     scripts/kit-shot-smoke.ts
 *
 * Canon has no reference images yet, so the run first draws one reference per
 * element (C02 from canon, an outfit, a location, a prop), locks a smoke kit
 * on them, then runs one kit shot through generateKitShot with the real
 * Gateway image model, kit check and Blob store. Outputs land in
 * <repo>/.context/kit-shot-smoke/.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { put } from '@vercel/blob';
import { generateImage } from 'ai';
import { gateway } from '@/lib/ai/sdk';
import { getBlobCommandOptions } from '@/lib/blob-config';
import { KIT_SHOT_MODEL_PINS } from '@/lib/constants/ai-models';
import { generateKitShot, type KitShotBudget } from '@/lib/kits/generate';
import { gatewayKitJudge } from '@/lib/kits/kit-check';
import { lockKit, pinKit } from '@/lib/kits/lock';
import { blobKitShotStore, gatewayKitImageGenerator } from '@/lib/kits/runtime';
import type { KitElementInput } from '@/lib/kits/schema';

const RUN_BUDGET_USD = 1;
const REF_USD = 0.015;
const OUT_DIR = resolve(process.cwd(), '../../.context/kit-shot-smoke');
const RUN = randomUUID().slice(0, 8);

let spentUsd = 0;
function spend(usd: number): void {
  if (spentUsd + usd > RUN_BUDGET_USD) {
    throw new Error(`smoke budget: $${RUN_BUDGET_USD} cap reached`);
  }
  spentUsd += usd;
}

const REFS: ReadonlyArray<{
  id: string;
  kind: KitElementInput['kind'];
  spec: string;
  prompts: string[];
}> = [
  {
    id: 'model-c02',
    kind: 'model',
    spec: 'woman, 27, 175 cm, lean athletic; hair: black, short sculpted natural cut; eyes: deep brown, wide-set; face: heart-shaped, high cheekbones, full lips; luminous deep brown skin, long neck',
    prompts: [
      'Studio identity reference photo, front view head and shoulders, neutral grey seamless background, soft even light. Woman, 27, luminous deep brown skin, black short sculpted natural haircut, deep brown wide-set eyes, heart-shaped face, high cheekbones, full lips, long neck. Plain black crew-neck top. No text.',
      'Studio identity reference photo, three-quarter view head and shoulders, neutral grey seamless background, soft even light. Woman, 27, luminous deep brown skin, black short sculpted natural haircut, deep brown wide-set eyes, heart-shaped face, high cheekbones, full lips, long neck. Plain black crew-neck top. No text.',
    ],
  },
  {
    id: 'outfit-ivory-suit',
    kind: 'outfit',
    spec: 'oversized ivory wool suit, wide-leg trousers, cream silk shell top, no jewelry',
    prompts: [
      'Product flat-lay photo on a pale grey surface: oversized ivory wool suit jacket, matching wide-leg trousers and a cream silk shell top. Even soft light, no people, no text.',
    ],
  },
  {
    id: 'location-concrete-studio',
    kind: 'location',
    spec: 'architectural rehearsal space: raw concrete walls, tall steel-framed window, polished concrete floor',
    prompts: [
      'Empty architectural rehearsal space: raw concrete walls, one tall steel-framed window, polished concrete floor, soft daylight. No people, no text, no cables.',
    ],
  },
  {
    id: 'prop-ribbon-mic',
    kind: 'prop',
    spec: 'vintage brushed-steel ribbon microphone on a slim black stand',
    prompts: [
      'Product photo of a vintage brushed-steel ribbon microphone on a slim black stand, plain light grey background, no cables visible, no text.',
    ],
  },
];

async function drawRef(prompt: string, name: string) {
  spend(REF_USD);
  const result = await generateImage({
    model: gateway.image(KIT_SHOT_MODEL_PINS['retargeting-hero'].imageModelId),
    prompt,
    size: '1024x1024',
    n: 1,
    maxRetries: 0,
  });
  const first = result.images[0];
  if (!first) throw new Error(`reference ${name}: Gateway returned no image`);
  const bytes = Buffer.from(first.uint8Array);
  writeFileSync(resolve(OUT_DIR, `ref-${name}.png`), bytes);
  const blob = await put(`kits/smoke/${RUN}/refs/${name}.png`, bytes, {
    access: 'public',
    ...getBlobCommandOptions(),
    contentType: 'image/png',
    addRandomSuffix: false,
  });
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    url: blob.url,
  };
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const elements: KitElementInput[] = [];
  for (const ref of REFS) {
    const refs = [];
    for (const [index, prompt] of ref.prompts.entries()) {
      refs.push(await drawRef(prompt, `${ref.id}-${index}`));
    }
    elements.push({
      id: ref.id,
      kind: ref.kind,
      version: 1,
      name: ref.id,
      spec: ref.spec,
      refs,
      campaignEligible: true,
      source: null,
    });
  }
  elements.push(
    {
      id: 'style-window-light',
      kind: 'style',
      version: 1,
      name: 'Window light',
      spec: 'soft side light from a tall window, 50mm lens, eye level, shallow depth of field',
      refs: [],
      campaignEligible: true,
      source: null,
    },
    {
      id: 'retouch-white-space',
      kind: 'retouch',
      version: 1,
      name: 'White Space',
      spec: 'White Space retouch style',
      refs: [],
      campaignEligible: true,
      source: { canon: 'retouching', key: 'white-space' },
    }
  );
  const locked = lockKit({
    id: `smoke-${RUN}`,
    ownerId: 'kit-smoke',
    version: 1,
    name: 'Kit shot smoke',
    elements,
  });
  if (!locked.ok) throw new Error(`smoke kit did not lock: ${locked.reason}`);

  const pin = KIT_SHOT_MODEL_PINS['retargeting-hero'];
  const budget: KitShotBudget = {
    async reserveAttempt() {
      try {
        spend(pin.estimatedUsdPerImage + pin.estimatedUsdPerCheck);
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: (error as Error).message };
      }
    },
  };
  let lastImage: Buffer | null = null;
  const outcome = await generateKitShot(
    {
      jobId: `smoke-${RUN}`,
      kit: locked.kit,
      pin: pinKit(locked.kit),
      format: 'retargeting-hero',
      shot: {
        model: 'model-c02',
        outfit: 'outfit-ivory-suit',
        location: 'location-concrete-studio',
        style: 'style-window-light',
        props: ['prop-ribbon-mic'],
        activity:
          'sings into the ribbon microphone, eyes closed, one hand raised',
      },
    },
    {
      generateImage: async input => {
        lastImage = await gatewayKitImageGenerator(input);
        return lastImage;
      },
      judge: async input => {
        const verdict = await gatewayKitJudge(input);
        console.log('kit check verdict', JSON.stringify(verdict));
        return verdict;
      },
      budget,
      store: blobKitShotStore,
      alert: async record => console.error('ALERT', record),
    }
  );
  if (lastImage) writeFileSync(resolve(OUT_DIR, 'last-attempt.png'), lastImage);
  writeFileSync(
    resolve(OUT_DIR, 'outcome.json'),
    JSON.stringify(outcome, null, 2)
  );
  console.log(JSON.stringify({ status: outcome.status, spentUsd }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

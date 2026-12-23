/**
 * Kit engine gate run (JOV-17678). Spends real Gateway credit under a hard
 * $15 stop. Draws kit refs, locks one kit, runs 20 shots through
 * generateKitShot (2/5) and renders each pass into the 4 retargeting sizes
 * through renderRetargetingPackage (3/5).
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { put } from '@vercel/blob';
import { generateImage } from 'ai';
import { gateway } from '@/lib/ai/sdk';
import { getBlobCommandOptions } from '@/lib/blob-config';
import { KIT_SHOT_MODEL_PINS } from '@/lib/constants/ai-models';
import {
  generateKitShot,
  type KitShotBudget,
  type KitShotOutcome,
} from '@/lib/kits/generate';
import { gatewayKitJudge } from '@/lib/kits/kit-check';
import { lockKit, pinKit } from '@/lib/kits/lock';
import { blobKitShotStore, gatewayKitImageGenerator } from '@/lib/kits/runtime';
import type { KitElementInput } from '@/lib/kits/schema';
import { renderRetargetingPackage } from '@/lib/retargeting/package';
import {
  getRetouchStyleVersion,
  WHITE_SPACE_STYLE_ID,
} from '@/lib/services/retouching/style';
import { LOCATION, MODELS, OUTFITS, PROPS, SHOTS } from './kit-gate-kit';

const RUN_BUDGET_USD = 15;
const REF_USD = 0.015;
const RUN = process.env.GATE_RUN_ID ?? randomUUID().slice(0, 8);
const OUT_DIR = resolve(
  process.env.HOME ?? '.',
  `.capy/work/gate-run/run-${RUN}`
);
const PIN = KIT_SHOT_MODEL_PINS['retargeting-hero'];
const COPY = {
  headline: "Don't lose your handle.",
  cta: { label: 'Claim your profile', href: 'https://jov.ie/claim' },
};

let spentUsd = 0;
function spend(usd: number): void {
  if (spentUsd + usd > RUN_BUDGET_USD)
    throw new Error(`gate budget: $${RUN_BUDGET_USD} cap reached`);
  spentUsd += usd;
}

async function drawRef(prompt: string, name: string) {
  spend(REF_USD);
  const result = await generateImage({
    model: gateway.image(PIN.imageModelId),
    prompt,
    size: '1024x1024',
    n: 1,
    maxRetries: 0,
  });
  const first = result.images[0];
  if (!first) throw new Error(`reference ${name}: Gateway returned no image`);
  const bytes = Buffer.from(first.uint8Array);
  writeFileSync(resolve(OUT_DIR, 'refs', `${name}.png`), bytes);
  const blob = await put(`kits/gate/${RUN}/refs/${name}.png`, bytes, {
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

async function pool<T, R>(
  items: T[],
  size: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as T, i);
      }
    })
  );
  return out;
}

async function main() {
  mkdirSync(resolve(OUT_DIR, 'refs'), { recursive: true });
  mkdirSync(resolve(OUT_DIR, 'shots'), { recursive: true });
  const defs = [...MODELS, ...OUTFITS, ...PROPS, LOCATION];
  const elements: KitElementInput[] = await pool(defs, 4, async def => ({
    id: def.id,
    kind: def.kind,
    version: 1,
    name: def.name,
    spec: def.spec,
    refs: await Promise.all(
      def.prompts.map((p, i) => drawRef(p, `${def.id}-${i}`))
    ),
    campaignEligible: true,
    source:
      def.kind === 'model'
        ? { canon: 'canon/virtual-models.json', key: def.name }
        : def.kind === 'location'
          ? { canon: 'JovieInc/BubblegumFactory/PROMPTS.md', key: 'live-room' }
          : null,
  }));
  elements.push(
    {
      id: 'style-live-room-editorial',
      kind: 'style',
      version: 1,
      name: 'Live room editorial',
      spec: 'motivated soft key from the LED-backlit acoustic wall, gentle fill, 50mm lens, eye level, shallow depth of field, premium documentary editorial',
      refs: [],
      campaignEligible: true,
      source: null,
    },
    {
      id: `retouch-${WHITE_SPACE_STYLE_ID}`,
      kind: 'retouch',
      version: 1,
      name: 'White Space',
      spec: `White Space retouch style, prompt sha256 ${getRetouchStyleVersion()}`,
      refs: [],
      campaignEligible: true,
      source: {
        canon: 'apps/web/lib/services/retouching/styles/white-space.md',
        key: WHITE_SPACE_STYLE_ID,
      },
    }
  );
  const locked = lockKit({
    id: `gate-${RUN}`,
    ownerId: 'kit-gate',
    version: 1,
    name: 'Retargeting gate kit',
    elements,
  });
  if (!locked.ok) throw new Error(`gate kit did not lock: ${locked.reason}`);
  writeFileSync(
    resolve(OUT_DIR, 'kit.json'),
    JSON.stringify(locked.kit, null, 2)
  );
  console.log('kit locked', { refsSpentUsd: spentUsd });

  const budget: KitShotBudget = {
    async reserveAttempt() {
      try {
        spend(PIN.estimatedUsdPerImage + PIN.estimatedUsdPerCheck);
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: (error as Error).message };
      }
    },
  };
  const pin = pinKit(locked.kit);
  const results = await pool(SHOTS, 4, async (shot, index) => {
    const id = `shot-${String(index + 1).padStart(2, '0')}`;
    const lastAttempt: { image: Buffer | null } = { image: null };
    let outcome: KitShotOutcome;
    try {
      outcome = await generateKitShot(
        {
          jobId: `gate-${RUN}-${id}`,
          kit: locked.kit,
          pin,
          format: 'retargeting-hero',
          shot: {
            ...shot,
            location: LOCATION.id,
            style: 'style-live-room-editorial',
          },
        },
        {
          generateImage: async input => {
            lastAttempt.image = await gatewayKitImageGenerator(input);
            return lastAttempt.image;
          },
          judge: gatewayKitJudge,
          budget,
          store: blobKitShotStore,
          alert: async record =>
            console.error('ALERT', id, record.reason, record.detail),
        }
      );
    } catch (error) {
      return { id, shot, status: 'crashed', error: String(error) };
    }
    writeFileSync(
      resolve(OUT_DIR, 'shots', `${id}.json`),
      JSON.stringify(outcome, null, 2)
    );
    if (outcome.status !== 'passed') {
      if (lastAttempt.image)
        writeFileSync(
          resolve(OUT_DIR, 'shots', `${id}-last-failed.png`),
          lastAttempt.image
        );
      console.log(id, 'FAILED', outcome.failure.reason, outcome.failure.detail);
      return {
        id,
        shot,
        status: 'failed',
        reason: outcome.failure.reason,
        detail: outcome.failure.detail,
        attempts: outcome.failure.attempts,
      };
    }
    if (lastAttempt.image)
      writeFileSync(
        resolve(OUT_DIR, 'shots', `${id}-hero.png`),
        lastAttempt.image
      );
    const sizes: Array<{ key: string; file: string; lintOk: boolean }> = [];
    let renderError: string | null = null;
    try {
      const pkg = await renderRetargetingPackage({
        hero: { url: outcome.url },
        ...COPY,
      });
      for (const creative of pkg.creatives) {
        const file = `${id}-${creative.layout.width}x${creative.layout.height}.png`;
        writeFileSync(resolve(OUT_DIR, 'shots', file), creative.png);
        sizes.push({
          key: creative.layout.key,
          file,
          lintOk: creative.lint.ok,
        });
      }
    } catch (error) {
      renderError = String(error);
    }
    console.log(
      id,
      'PASSED attempt',
      outcome.provenance.attempt,
      renderError ? `render error ${renderError}` : `${sizes.length} sizes`
    );
    return {
      id,
      shot,
      status: 'passed',
      url: outcome.url,
      attempt: outcome.provenance.attempt,
      attempts: outcome.attempts,
      estimatedUsd: outcome.estimatedUsd,
      subjectBox: outcome.provenance.subjectBox,
      sizes,
      renderError,
    };
  });
  writeFileSync(
    resolve(OUT_DIR, 'results.json'),
    JSON.stringify(
      {
        run: RUN,
        spentUsd,
        imageModel: PIN.imageModelId,
        checkModel: PIN.checkModelId,
        results,
      },
      null,
      2
    )
  );
  const passed = results.filter(r => r.status === 'passed').length;
  console.log(
    JSON.stringify(
      { run: RUN, passed, total: SHOTS.length, spentUsd, outDir: OUT_DIR },
      null,
      2
    )
  );
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

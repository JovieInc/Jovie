import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { generateImage } from 'ai';
import sharp from 'sharp';
import { CHLOE_CINEMATIC_STILLS as recipe } from '@/data/marketing/mediaRecipes';
import { CINEMATIC_STILL_IMAGE_MODEL } from '@/lib/constants/ai-models';
import { scoreMedia } from '../../../../scripts/vision/media-score.mjs';
import {
  createArtEvaluatorGate,
  generateMarketingImage,
} from './generate-image';
import {
  type ImageGenerationAdapter,
  marketingImagePrompt,
} from './image-adapter';

type Slot = keyof typeof recipe.slots;
const provider = 'vercel-gateway';
const model = CINEMATIC_STILL_IMAGE_MODEL;
const family = 'bfl';

/** Center crop the delivered pixels to the largest exact 12:5 rectangle. */
export async function cropCinematicStill(bytes: Uint8Array) {
  const image = sharp(bytes);
  const { autoOrient, pages = 1 } = await image.metadata();
  const { width, height } = autoOrient;
  const [horizontal, vertical] = recipe.cropRatio;
  const scale = Math.floor(Math.min(width / horizontal, height / vertical));
  if (pages !== 1 || !scale) {
    throw new Error('FLUX must return a still large enough to crop');
  }
  const cropWidth = scale * horizontal;
  const cropHeight = scale * vertical;
  const { data, info } = await image
    .autoOrient()
    .extract({
      left: Math.floor((width - cropWidth) / 2),
      top: Math.floor((height - cropHeight) / 2),
      width: cropWidth,
      height: cropHeight,
    })
    .png()
    .toBuffer({ resolveWithObject: true });
  return {
    bytes: data,
    mime: 'image/png',
    width: info.width,
    height: info.height,
  };
}

function createCinematicAdapter(
  imageModel: Parameters<typeof generateImage>[0]['model'],
  styleReferences: readonly Buffer[]
): ImageGenerationAdapter {
  return {
    provider,
    model,
    family,
    async generate(request) {
      try {
        const { image } = await generateImage({
          model: imageModel,
          prompt: {
            images: [...styleReferences],
            text: marketingImagePrompt(request),
          },
          aspectRatio: recipe.draftAspectRatio,
          providerOptions: { bfl: { mode: 'fast' } },
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(120_000),
        });
        return {
          status: 'generated',
          provider,
          model,
          ...(await cropCinematicStill(image.uint8Array)),
        };
      } catch {
        return {
          status: 'failed',
          provider,
          reason: 'FLUX generation or crop failed',
        };
      }
    },
  };
}

export async function generateCinematicStills({
  slot,
  outDir,
  adapter,
  review = createArtEvaluatorGate({ judgeModel: 'anthropic/claude-opus-5.5' }),
}: {
  slot: Slot;
  outDir: string;
  adapter: ImageGenerationAdapter;
  review?: ReturnType<typeof createArtEvaluatorGate>;
}) {
  const brief = recipe.brief;
  const palette = recipe.palette.map(({ role, hex }) => role + ' ' + hex);
  const prompt = [
    recipe.slots[slot],
    recipe.styleReferenceUse,
    'Use these design-system scene colors at generation time: ' +
      palette.join(', ') +
      '. Select one dominant accent.',
  ].join('\n');
  await mkdir(outDir);

  // The existing media gate scores every crop. Opus only sees the shortlist.
  const candidates = [];
  for (let index = 1; index <= recipe.candidatesPerSlot; index++) {
    const assetId = slot + '-' + index;
    let score: Awaited<ReturnType<typeof scoreMedia>> | undefined;
    const result = await generateMarketingImage({
      assetId,
      outDir,
      adapter,
      request: {
        recipeId: recipe.recipeId,
        characterId: null,
        width: 16,
        height: 9,
        quietZone: recipe.quietZone,
        prompt,
        brief,
      },
      artGate: async ({ imagePath }) => {
        score = await scoreMedia(imagePath);
        return {
          ok: score.passed,
          judgeModel: 'deterministic',
          modes: ['aspect', 'chroma'],
          notes: [],
        };
      },
    });
    candidates.push({ assetId, result, score });
    if (
      result.status === 'failed' ||
      result.status === 'credentials-unavailable'
    ) {
      break;
    }
  }

  const ranked = candidates
    .flatMap(({ result, score }) =>
      result.status === 'generated' && score?.chroma?.passed
        ? [{ result, chroma: score.chroma }]
        : []
    )
    .sort(
      (a, b) =>
        a.chroma.secondaryMass - b.chroma.secondaryMass ||
        a.chroma.orangeMass - b.chroma.orangeMass
    )
    .slice(0, recipe.shortlistSize);
  const shortlist = [];
  for (const { result } of ranked) {
    const evaluation = await review({
      imagePath: result.assetPath,
      brief,
      characterId: null,
      producerFamily: adapter.family,
    });
    shortlist.push({ assetPath: result.assetPath, evaluation });
  }

  const report = { slot, candidates, shortlist };
  await writeFile(
    join(outDir, 'shortlist.json'),
    JSON.stringify(report, null, 2) + '\n'
  );
  return report;
}

async function main() {
  const { values } = parseArgs({
    options: {
      slot: { type: 'string' },
      out: { type: 'string' },
      ref: { type: 'string', multiple: true },
      'use-gateway-credit': { type: 'boolean' },
    },
  });
  const { slot, out, ref } = values;
  if (
    !slot ||
    !Object.hasOwn(recipe.slots, slot) ||
    !out ||
    !ref?.length ||
    ref.length > 10
  ) {
    throw new Error(
      'Supply --slot (' +
        Object.keys(recipe.slots).join(', ') +
        '), --out DIR and one to ten --ref FILE arguments.'
    );
  }
  const key = process.env.AI_GATEWAY_API_KEY?.trim();
  if (!values['use-gateway-credit'] || !key || !process.env.DOPPLER_PROJECT) {
    throw new Error(
      'Run with dev Doppler credentials and --use-gateway-credit after verifying sufficient existing Gateway credit.'
    );
  }
  const references = await Promise.all(
    ref.map(async path => {
      const bytes = await readFile(path);
      const { format, pages = 1 } = await sharp(bytes).metadata();
      if (pages !== 1 || !['png', 'jpeg', 'webp'].includes(format ?? '')) {
        throw new Error('Style references must be PNG, JPEG or WebP stills.');
      }
      return bytes;
    })
  );
  const { gateway } = await import('@/lib/ai/sdk');
  const outDir = resolve(out);
  const report = await generateCinematicStills({
    slot: slot as Slot,
    outDir,
    adapter: createCinematicAdapter(gateway.image(model), references),
  });
  console.log(join(outDir, 'shortlist.json'));
  if (
    report.candidates.length !== recipe.candidatesPerSlot ||
    report.shortlist.filter(({ evaluation }) => evaluation.ok).length !==
      recipe.shortlistSize
  ) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  void main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

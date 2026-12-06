import 'server-only';
import sharp from 'sharp';
import { z } from 'zod';
import { gateway, generateObject } from '@/lib/ai/sdk';
import { buildAiTelemetry } from '@/lib/ai/telemetry';
import { CHAT_MODEL } from '@/lib/constants/ai-models';
import type { LintViolation } from './deterministic';
import { VISION_BLOCK_CONFIDENCE } from './policy';

const flagSchema = z.object({
  present: z.boolean(),
  confidence: z.number().min(0).max(1),
  note: z.string().max(240),
});

export const visionVerdictSchema = z.object({
  productUiScreenshot: flagSchema,
  identifiableFace: flagSchema,
  visibleCables: flagSchema,
  textOverText: flagSchema,
});

export type VisionVerdict = z.infer<typeof visionVerdictSchema>;

export type VisionJudge = (image: Buffer) => Promise<VisionVerdict>;

const VISION_PROMPT = [
  'You are a strict art-director QA judge for marketing imagery.',
  'Report four independent flags, each with a confidence from 0 to 1 and a one-line note.',
  'productUiScreenshot: the image is or contains a screenshot or mockup of software UI, such as app windows, dashboards, browser chrome or phone-screen captures. Abstract plates and photography are not.',
  'identifiableFace: a human face clear enough to recognise a person. Tiny, blurred or silhouetted figures do not count.',
  'visibleCables: visible cables, plugs, power strips or tangled wiring anywhere in frame.',
  'textOverText: any text laid over other text, or over artwork that itself contains legible text.',
  'Answer present=false when unsure, and say why in the note.',
].join(' ');

/** Downscaled JPEG keeps the judge call cheap and under payload limits. */
async function prepareForJudge(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes)
    .rotate()
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: { r: 0, g: 0, b: 0 } })
    .jpeg({ quality: 82 })
    .toBuffer();
}

/**
 * Default judge, behind the repo AI client layer (`@/lib/ai/sdk`): same
 * gateway allowlist, routing, credit failover and spend tags as every other
 * call. No provider SDK is imported here.
 */
export const gatewayVisionJudge: VisionJudge = async image => {
  const prepared = await prepareForJudge(image);
  const result = await generateObject({
    model: gateway(CHAT_MODEL),
    schema: visionVerdictSchema,
    maxOutputTokens: 600,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: VISION_PROMPT },
          { type: 'image', image: prepared, mediaType: 'image/jpeg' },
        ],
      },
    ],
    experimental_telemetry: buildAiTelemetry({
      functionId: 'marketing-asset-taste-judge',
    }),
  });
  return result.object;
};

const VISION_RULES: ReadonlyArray<
  readonly [keyof VisionVerdict, LintViolation['rule'], string]
> = [
  [
    'productUiScreenshot',
    'product-ui-screenshot',
    'looks like product UI; product UI is code, not an image',
  ],
  ['identifiableFace', 'identifiable-face', 'shows an identifiable face'],
  [
    'visibleCables',
    'visible-cables',
    'shows visible cables, plugs or power strips',
  ],
  ['textOverText', 'text-over-text', 'has text over text'],
];

/** Pure mapping from a verdict to violations, so each rule is unit-testable. */
export function violationsFromVerdict(verdict: VisionVerdict): LintViolation[] {
  const out: LintViolation[] = [];
  for (const [key, rule, label] of VISION_RULES) {
    const flag = verdict[key];
    if (flag.present && flag.confidence >= VISION_BLOCK_CONFIDENCE) {
      out.push({ rule, message: `${label} (${flag.note})` });
    }
  }
  return out;
}

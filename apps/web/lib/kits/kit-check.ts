import 'server-only';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { gateway, generateObject } from '@/lib/ai/sdk';
import { buildAiTelemetry } from '@/lib/ai/telemetry';
import type { KitShotModelPin } from '@/lib/constants/ai-models';
import {
  type BannedAssetConfig,
  findBannedAsset,
} from '@/lib/media/marketing-asset/banned';
import { VISION_BLOCK_CONFIDENCE } from '@/lib/media/marketing-asset/policy';
import { gateRetouchIdentity } from '@/lib/services/retouching/identity-rules';
import type { LockedKitElement } from './schema';
import type { PickedRef } from './shot';

/** Judges write long notes; they are clipped when fed back into a prompt. */
const noteSchema = z.string().transform(note => note.slice(0, 240));

const flagSchema = z.object({
  present: z.boolean(),
  confidence: z.number().min(0).max(1),
  note: noteSchema,
});

/** Normalised 0-1 box around the main subject's face, for copy placement. */
export const subjectBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
});

export type SubjectBox = z.infer<typeof subjectBoxSchema>;

export const kitVerdictSchema = z.object({
  identity: z.object({
    match: z.boolean(),
    confidence: z.enum(['confident', 'low', 'ambiguous']),
    note: noteSchema,
  }),
  wardrobe: flagSchema,
  location: flagSchema,
  missingProps: z.array(z.string()).max(8),
  extraPeople: flagSchema,
  productUiScreenshot: flagSchema,
  visibleCables: flagSchema,
  textInImage: flagSchema,
  subjectBox: subjectBoxSchema.nullable(),
});

export type KitVerdict = z.infer<typeof kitVerdictSchema>;

export interface KitJudgeInput {
  readonly image: Buffer;
  readonly elements: readonly LockedKitElement[];
  readonly refs: readonly PickedRef[];
  readonly pin: KitShotModelPin;
}

export type KitJudge = (input: KitJudgeInput) => Promise<KitVerdict>;

export type KitCheckRule =
  | 'unreadable'
  | 'min-size'
  | 'banned-asset'
  | 'identity-drift'
  | 'identity-refusal'
  | 'wardrobe-drift'
  | 'location-drift'
  | 'missing-prop'
  | 'extra-people'
  | 'product-ui-screenshot'
  | 'visible-cables'
  | 'text-in-image';

export interface KitCheckViolation {
  readonly rule: KitCheckRule;
  readonly message: string;
}

export type KitCheckResult =
  | {
      readonly ok: true;
      readonly sha256: string;
      readonly width: number;
      readonly height: number;
      readonly subjectBox: SubjectBox | null;
    }
  | {
      readonly ok: false;
      readonly sha256: string;
      readonly violations: readonly KitCheckViolation[];
    };

/** Judge refs per element kind: enough to compare identity without paying for all of them. */
const JUDGE_REFS_PER_KIND: Readonly<Record<string, number>> = {
  model: 2,
  outfit: 1,
  location: 1,
};

function describeElements(elements: readonly LockedKitElement[]): string {
  return elements
    .map(
      element =>
        `${element.kind} "${element.name}" (${element.id}): ${element.spec}`
    )
    .join('\n');
}

function judgePrompt(input: KitJudgeInput, refIds: readonly string[]): string {
  return [
    'You are a strict QA judge for a locked photo kit. The FIRST image is the candidate.',
    `The following images are canonical kit references, in this order: ${refIds.join(', ')}.`,
    'Kit elements the candidate must match:',
    describeElements(input.elements),
    'identity: does the main person match the model references (same face structure, age, skin tone, hair, distinctive traits)? confidence is "confident" only when the face is clear enough to tell.',
    'wardrobe.present: the outfit worn matches the outfit element. location.present: the setting matches the location element.',
    'missingProps: ids of prop elements that are not visible.',
    'extraPeople: any person besides the one model. productUiScreenshot: software UI or screens. visibleCables: cables, plugs or power strips. textInImage: any legible text, logos or watermarks.',
    'subjectBox: normalised box around the model face, or null when there is no face.',
    'Answer conservatively: when unsure about a match, say it does not match and explain in the note.',
  ].join('\n');
}

function selectJudgeRefs(
  refs: readonly PickedRef[],
  elements: readonly LockedKitElement[]
): PickedRef[] {
  const kindOf = new Map(elements.map(element => [element.id, element.kind]));
  const taken = new Map<string, number>();
  const out: PickedRef[] = [];
  for (const ref of refs) {
    const kind = kindOf.get(ref.elementId);
    if (!kind) continue;
    const used = taken.get(kind) ?? 0;
    if (used >= (JUDGE_REFS_PER_KIND[kind] ?? 0)) continue;
    taken.set(kind, used + 1);
    out.push(ref);
  }
  return out;
}

async function prepareForJudge(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes)
    .rotate()
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: { r: 0, g: 0, b: 0 } })
    .jpeg({ quality: 82 })
    .toBuffer();
}

/**
 * Default kit judge through the repo AI client layer. Runs on the pinned
 * vision model (the only allowlisted model with image input) and sees the
 * candidate next to the kit's model, outfit and location references.
 */
export const gatewayKitJudge: KitJudge = async input => {
  const refs = selectJudgeRefs(input.refs, input.elements);
  const result = await generateObject({
    model: gateway(input.pin.checkModelId),
    schema: kitVerdictSchema,
    maxOutputTokens: 2000,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: judgePrompt(
              input,
              refs.map(ref => ref.elementId)
            ),
          },
          {
            type: 'image',
            image: await prepareForJudge(input.image),
            mediaType: 'image/jpeg',
          },
          ...refs.map(ref => ({
            type: 'image' as const,
            image: new URL(ref.url),
          })),
        ],
      },
    ],
    experimental_telemetry: buildAiTelemetry({ functionId: 'kit-shot-check' }),
  });
  return result.object;
};

function blocking(flag: { present: boolean; confidence: number }): boolean {
  return flag.present && flag.confidence >= VISION_BLOCK_CONFIDENCE;
}

/** Pure mapping from a verdict to violations, so each rule is unit-testable. */
export function violationsFromKitVerdict(
  verdict: KitVerdict,
  elements: readonly LockedKitElement[]
): KitCheckViolation[] {
  const out: KitCheckViolation[] = [];
  const identityGate = gateRetouchIdentity({
    identityConfidence: verdict.identity.confidence,
  });
  if (identityGate.disposition === 'refuse') {
    out.push({
      rule: 'identity-refusal',
      message: `identity is ${verdict.identity.confidence}, below the refusal floor (${verdict.identity.note})`,
    });
  } else if (!verdict.identity.match) {
    out.push({
      rule: 'identity-drift',
      message: `the person does not match the model references (${verdict.identity.note})`,
    });
  }
  const wardrobe = verdict.wardrobe;
  if (!wardrobe.present || wardrobe.confidence < VISION_BLOCK_CONFIDENCE) {
    out.push({
      rule: 'wardrobe-drift',
      message: `the outfit does not match the kit (${wardrobe.note})`,
    });
  }
  const location = verdict.location;
  if (!location.present || location.confidence < VISION_BLOCK_CONFIDENCE) {
    out.push({
      rule: 'location-drift',
      message: `the setting does not match the kit (${location.note})`,
    });
  }
  const propIds = new Set(
    elements
      .filter(element => element.kind === 'prop')
      .map(element => element.id)
  );
  for (const prop of verdict.missingProps) {
    if (propIds.has(prop)) {
      out.push({
        rule: 'missing-prop',
        message: `prop ${prop} is not visible`,
      });
    }
  }
  if (blocking(verdict.extraPeople)) {
    out.push({
      rule: 'extra-people',
      message: `someone besides the model is in frame (${verdict.extraPeople.note})`,
    });
  }
  if (blocking(verdict.productUiScreenshot)) {
    out.push({
      rule: 'product-ui-screenshot',
      message: `shows software UI (${verdict.productUiScreenshot.note})`,
    });
  }
  if (blocking(verdict.visibleCables)) {
    out.push({
      rule: 'visible-cables',
      message: `shows cables, plugs or power strips (${verdict.visibleCables.note})`,
    });
  }
  if (blocking(verdict.textInImage)) {
    out.push({
      rule: 'text-in-image',
      message: `has legible text, a logo or a watermark (${verdict.textInImage.note})`,
    });
  }
  return out;
}

export interface KitCheckInput extends KitJudgeInput {
  readonly judge: KitJudge;
  readonly fileName: string;
  readonly bannedAssets?: BannedAssetConfig;
}

/**
 * The kit check every generated image passes before a person can see it.
 * Deterministic checks first (decode, size, banned list), then the vision
 * judge. Fails closed: a judge error throws, and the caller records it.
 */
export async function runKitCheck(
  input: KitCheckInput
): Promise<KitCheckResult> {
  const sha256 = createHash('sha256').update(input.image).digest('hex');
  const violations: KitCheckViolation[] = [];
  const banned = findBannedAsset(
    { fileName: input.fileName, sha256 },
    input.bannedAssets
  );
  if (banned) violations.push({ rule: 'banned-asset', message: banned });

  let width = 0;
  let height = 0;
  try {
    const meta = await sharp(input.image).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
  } catch {
    violations.push({
      rule: 'unreadable',
      message: 'image could not be decoded',
    });
    return { ok: false, sha256, violations };
  }
  const [minWidth, minHeight] = input.pin.size.split('x').map(Number);
  if (width < (minWidth ?? 0) || height < (minHeight ?? 0)) {
    violations.push({
      rule: 'min-size',
      message: `${width}x${height} is below the pinned ${input.pin.size}`,
    });
  }
  if (violations.length > 0) return { ok: false, sha256, violations };

  const verdict = await input.judge(input);
  const judged = violationsFromKitVerdict(verdict, input.elements);
  if (judged.length > 0) return { ok: false, sha256, violations: judged };
  return { ok: true, sha256, width, height, subjectBox: verdict.subjectBox };
}

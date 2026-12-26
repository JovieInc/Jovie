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
    'Answer each field on its own, looking only at the candidate. Each note explains that field alone and never describes another field.',
    'identity: does the main person match the model references (same face structure, age, skin tone, hair, distinctive traits)? confidence is "confident" when the face is visible and sharp enough to compare, even if small; use "low" or "ambiguous" only when the face is turned away, blurred, cropped or hidden.',
    'wardrobe.present: the clothes the person wears match the outfit element. location.present: the room matches the location element.',
    'missingProps: ids of prop elements that are not visible. An empty list when every prop is visible.',
    'extraPeople: first count every distinct human in the candidate, including the model. present is true only when that count is 2 or more; the model alone is never an extra person. The note gives the count and where any second person is.',
    'productUiScreenshot: present only when a phone, monitor, TV or tablet screen shows software UI. Instruments, furniture and clothing are never UI.',
    'visibleCables: present only when a cable, cord, plug or power strip is visible. Stands, straps and instrument strings are not cables.',
    'textInImage: present only when legible letters, numbers, logos or watermarks appear. Plain colour accents and markers without letters are not text.',
    'subjectBox: normalised box around the model face, or null when there is no face.',
    'Do not guess: a flag is present only when you can point to it in the candidate.',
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

/** Attempts per judge call: a reply that fails the schema is asked again once. */
const JUDGE_CALL_ATTEMPTS = 2;

function isUnparsedObject(error: unknown): boolean {
  return error instanceof Error && error.name === 'AI_NoObjectGeneratedError';
}

/**
 * One kit judge call through the repo AI client layer. Runs on the pinned
 * vision model (the only allowlisted model with image input) and sees the
 * candidate next to the kit's model, outfit and location references.
 */
export const gatewayKitJudgeOnce: KitJudge = async input => {
  const refs = selectJudgeRefs(input.refs, input.elements);
  const candidate = await prepareForJudge(input.image);
  for (let attempt = 1; ; attempt++) {
    try {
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
              { type: 'image', image: candidate, mediaType: 'image/jpeg' },
              ...refs.map(ref => ({
                type: 'image' as const,
                image: new URL(ref.url),
              })),
            ],
          },
        ],
        experimental_telemetry: buildAiTelemetry({
          functionId: 'kit-shot-check',
        }),
      });
      return result.object;
    } catch (error) {
      if (attempt >= JUDGE_CALL_ATTEMPTS || !isUnparsedObject(error)) {
        throw error;
      }
    }
  }
};

/** Independent judge calls per kit check; each field takes the majority answer. */
export const KIT_JUDGE_VOTES = 3;

function majority(values: readonly boolean[]): boolean {
  return values.filter(Boolean).length * 2 > values.length;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

type Flag = KitVerdict['wardrobe'];

function voteFlag(flags: readonly Flag[]): Flag {
  const present = majority(flags.map(flag => flag.present));
  const side = flags.filter(flag => flag.present === present);
  return {
    present,
    confidence: mean(side.map(flag => flag.confidence)),
    note: side[0]?.note ?? '',
  };
}

const CONFIDENCE_ORDER = ['confident', 'low', 'ambiguous'] as const;

/**
 * Combines independent verdicts field by field. A rule blocks only when most
 * judges see the problem, so one misread no longer fails a clean shot, and a
 * problem the judges agree on still blocks. Identity confidence takes the
 * median, rounding toward less confident on an even split, so the refusal
 * floor still holds when most judges cannot see the face.
 */
export function voteKitVerdicts(verdicts: readonly KitVerdict[]): KitVerdict {
  const first = verdicts[0];
  if (!first) throw new TypeError('no kit verdicts to vote on');
  const identityMatch = majority(verdicts.map(v => v.identity.match));
  const ranks = verdicts
    .map(v => CONFIDENCE_ORDER.indexOf(v.identity.confidence))
    .sort((a, b) => a - b);
  const confidence =
    CONFIDENCE_ORDER[ranks[Math.floor(ranks.length / 2)] ?? 2] ?? 'ambiguous';
  const identityNote =
    verdicts.find(v => v.identity.match === identityMatch)?.identity.note ??
    first.identity.note;
  const propVotes = new Map<string, number>();
  for (const verdict of verdicts) {
    for (const prop of new Set(verdict.missingProps)) {
      propVotes.set(prop, (propVotes.get(prop) ?? 0) + 1);
    }
  }
  return {
    identity: { match: identityMatch, confidence, note: identityNote },
    wardrobe: voteFlag(verdicts.map(v => v.wardrobe)),
    location: voteFlag(verdicts.map(v => v.location)),
    missingProps: [...propVotes]
      .filter(([, votes]) => votes * 2 > verdicts.length)
      .map(([prop]) => prop),
    extraPeople: voteFlag(verdicts.map(v => v.extraPeople)),
    productUiScreenshot: voteFlag(verdicts.map(v => v.productUiScreenshot)),
    visibleCables: voteFlag(verdicts.map(v => v.visibleCables)),
    textInImage: voteFlag(verdicts.map(v => v.textInImage)),
    subjectBox: verdicts.find(v => v.subjectBox)?.subjectBox ?? null,
  };
}

/**
 * Runs `votes` independent judge calls and votes. Fails closed: unless a
 * majority of calls return a verdict, the check is unavailable.
 */
export function consensusKitJudge(
  judge: KitJudge,
  votes: number = KIT_JUDGE_VOTES
): KitJudge {
  return async input => {
    const settled = await Promise.allSettled(
      Array.from({ length: votes }, () => judge(input))
    );
    const verdicts = settled.flatMap(result =>
      result.status === 'fulfilled' ? [result.value] : []
    );
    if (verdicts.length * 2 <= votes) {
      const failure = settled.find(result => result.status === 'rejected');
      throw failure?.status === 'rejected'
        ? failure.reason
        : new Error('kit judge returned no verdict');
    }
    return voteKitVerdicts(verdicts);
  };
}

/** Default kit judge: three independent Gateway calls, majority per field. */
export const gatewayKitJudge: KitJudge = consensusKitJudge(gatewayKitJudgeOnce);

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

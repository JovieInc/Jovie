import { createHash } from 'node:crypto';
import {
  KIT_SHOT_MODEL_PINS,
  type KitShotFormat,
  type KitShotModelPin,
} from '@/lib/constants/ai-models';
import {
  getRetouchStyleVersion,
  WHITE_SPACE_STYLE_ID,
  WHITE_SPACE_STYLE_PROMPT,
} from '@/lib/services/retouching/style';
import {
  type KitCheckViolation,
  type KitJudge,
  runKitCheck,
  type SubjectBox,
} from './kit-check';
import type { KitPin, LockedKit, LockedKitElement } from './schema';
import { type KitShotProvenance, type PickedRef, planKitShot } from './shot';

/** One first try plus two retries with the failure reason fed back. */
export const KIT_SHOT_MAX_ATTEMPTS = 3;

/** Hard stop per job. Three attempts at the pinned price fit well under it. */
export const KIT_SHOT_JOB_BUDGET_USD = 0.25;

export interface KitShotRequest {
  readonly jobId: string;
  readonly kit: LockedKit;
  readonly pin: KitPin;
  readonly shot: unknown;
  readonly format: KitShotFormat;
}

export interface KitImageGenerationInput {
  readonly pin: KitShotModelPin;
  readonly prompt: string;
  readonly refs: readonly PickedRef[];
}

export type KitImageGenerator = (
  input: KitImageGenerationInput
) => Promise<Buffer>;

export type KitBudgetDecision =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/** Daily caps through the shared usage limiters; fails closed when storage is down. */
export interface KitShotBudget {
  reserveAttempt(ownerId: string): Promise<KitBudgetDecision>;
}

export interface KitRetouchProvenance {
  readonly elementId: string;
  readonly version: number;
  readonly digest: string;
  readonly styleId: typeof WHITE_SPACE_STYLE_ID;
  readonly styleVersion: string;
}

export interface KitShotImageProvenance {
  readonly jobId: string;
  readonly plan: KitShotProvenance;
  readonly format: KitShotFormat;
  readonly imageModelId: string;
  readonly size: string;
  readonly checkModelId: string;
  readonly promptSha256: string;
  readonly retouch: KitRetouchProvenance | null;
  readonly attempt: number;
  readonly imageSha256: string;
  readonly width: number;
  readonly height: number;
  readonly subjectBox: SubjectBox | null;
  readonly generatedAt: string;
}

export interface KitShotAttempt {
  readonly attempt: number;
  readonly violations: readonly KitCheckViolation[];
}

export type KitShotFailureReason =
  | 'plan-rejected'
  | 'unsupported-retouch'
  | 'budget-exhausted'
  | 'generation-error'
  | 'check-unavailable'
  | 'kit-check-failed';

export interface KitShotFailureRecord {
  readonly jobId: string;
  readonly ownerId: string;
  readonly kitId: string;
  readonly format: KitShotFormat;
  readonly reason: KitShotFailureReason;
  readonly detail: string;
  readonly attempts: readonly KitShotAttempt[];
  readonly estimatedUsd: number;
  /** Failed generations never count as output or as spend against the creator. */
  readonly countsAgainstCreator: false;
  readonly failedAt: string;
}

export interface KitShotStore {
  savePassing(input: {
    readonly ownerId: string;
    readonly image: Buffer;
    readonly provenance: KitShotImageProvenance;
  }): Promise<{ readonly url: string }>;
  recordFailure(record: KitShotFailureRecord): Promise<void>;
}

export interface KitShotDeps {
  readonly generateImage: KitImageGenerator;
  readonly judge: KitJudge;
  readonly budget: KitShotBudget;
  readonly store: KitShotStore;
  /** Raised for failures a person must look at (infra, budget). */
  readonly alert: (record: KitShotFailureRecord) => Promise<void>;
  readonly now?: () => Date;
}

export type KitShotOutcome =
  | {
      readonly status: 'passed';
      readonly url: string;
      readonly provenance: KitShotImageProvenance;
      readonly attempts: readonly KitShotAttempt[];
      readonly estimatedUsd: number;
    }
  | { readonly status: 'failed'; readonly failure: KitShotFailureRecord };

const ALERT_REASONS: ReadonlySet<KitShotFailureReason> = new Set([
  'budget-exhausted',
  'generation-error',
  'check-unavailable',
]);

function elementLine(element: LockedKitElement): string {
  return `${element.kind} "${element.name}": ${element.spec}`;
}

/**
 * The only text that reaches the image model: locked element specs, the
 * activity, the retouch finish and, on a retry, the previous failure. No
 * free text from a person goes in on its own.
 */
export function buildKitShotPrompt(input: {
  readonly elements: readonly LockedKitElement[];
  readonly refs: readonly PickedRef[];
  readonly activity: string;
  readonly retouch: boolean;
  readonly feedback: readonly KitCheckViolation[];
}): string {
  const sections = [
    'Photorealistic editorial campaign photograph of exactly one person.',
    `Reference images, in order: ${input.refs.map(ref => ref.elementId).join(', ')}. Match every reference exactly: same person, same outfit, same props, same location, same light.`,
    `Locked kit:\n${input.elements.map(elementLine).join('\n')}`,
    `Action: ${input.activity}`,
    'Never add text, logos, watermarks, signage, screens, software UI, cables or other people.',
  ];
  if (input.retouch) {
    sections.push(
      `Finish the image in this retouch style:\n${WHITE_SPACE_STYLE_PROMPT}`
    );
  }
  if (input.feedback.length > 0) {
    sections.push(
      `The previous attempt failed the kit check. Fix exactly these problems:\n${input.feedback
        .map((violation, index) => `${index + 1}. ${violation.message}`)
        .join('\n')}`
    );
  }
  return sections.join('\n\n');
}

function retouchOf(kit: LockedKit): LockedKitElement | null | 'unsupported' {
  const element = kit.elements.find(candidate => candidate.kind === 'retouch');
  if (!element) return null;
  return element.source?.key === WHITE_SPACE_STYLE_ID ? element : 'unsupported';
}

function activityOf(shot: unknown): string {
  const activity = (shot as { activity?: unknown } | null)?.activity;
  return typeof activity === 'string' ? activity.trim() : '';
}

/**
 * Generates one kit shot: plan (1/5) -> generate on the pinned model -> kit
 * check -> up to two retries with the failure fed back. Only an image that
 * passes the check is stored and returned; every other path ends in a
 * recorded failure, and infra or budget failures also alert.
 */
export async function generateKitShot(
  request: KitShotRequest,
  deps: KitShotDeps
): Promise<KitShotOutcome> {
  const now = deps.now ?? (() => new Date());
  const pin = KIT_SHOT_MODEL_PINS[request.format];
  const attempts: KitShotAttempt[] = [];
  let estimatedUsd = 0;

  const fail = async (
    reason: KitShotFailureReason,
    detail: string
  ): Promise<KitShotOutcome> => {
    const failure: KitShotFailureRecord = {
      jobId: request.jobId,
      ownerId: request.kit.ownerId,
      kitId: request.kit.id,
      format: request.format,
      reason,
      detail,
      attempts,
      estimatedUsd,
      countsAgainstCreator: false,
      failedAt: now().toISOString(),
    };
    await deps.store.recordFailure(failure);
    if (ALERT_REASONS.has(reason)) await deps.alert(failure);
    return { status: 'failed', failure };
  };

  const plan = planKitShot({
    kit: request.kit,
    pin: request.pin,
    imageModelId: pin.imageModelId,
    shot: request.shot,
  });
  if (!plan.ok) {
    return fail(
      'plan-rejected',
      plan.violations.map(violation => violation.message).join('; ')
    );
  }
  const retouch = retouchOf(request.kit);
  if (retouch === 'unsupported') {
    return fail(
      'unsupported-retouch',
      `only the ${WHITE_SPACE_STYLE_ID} retouch element is supported`
    );
  }

  const attemptUsd = pin.estimatedUsdPerImage + pin.estimatedUsdPerCheck;
  let feedback: readonly KitCheckViolation[] = [];
  for (let attempt = 1; attempt <= KIT_SHOT_MAX_ATTEMPTS; attempt++) {
    if (estimatedUsd + attemptUsd > KIT_SHOT_JOB_BUDGET_USD) {
      return fail(
        'budget-exhausted',
        `next attempt would pass the $${KIT_SHOT_JOB_BUDGET_USD} job cap`
      );
    }
    const reserved = await deps.budget.reserveAttempt(request.kit.ownerId);
    if (!reserved.ok) return fail('budget-exhausted', reserved.reason);

    const prompt = buildKitShotPrompt({
      elements: plan.elements,
      refs: plan.refs,
      activity: activityOf(request.shot),
      retouch: retouch !== null,
      feedback,
    });
    estimatedUsd += pin.estimatedUsdPerImage;
    let image: Buffer;
    try {
      image = await deps.generateImage({ pin, prompt, refs: plan.refs });
    } catch (error) {
      return fail(
        'generation-error',
        error instanceof Error ? error.message : String(error)
      );
    }

    estimatedUsd += pin.estimatedUsdPerCheck;
    let check: Awaited<ReturnType<typeof runKitCheck>>;
    try {
      check = await runKitCheck({
        image,
        elements: plan.elements,
        refs: plan.refs,
        pin,
        judge: deps.judge,
        fileName: `${request.jobId}-${attempt}.png`,
      });
    } catch (error) {
      return fail(
        'check-unavailable',
        error instanceof Error ? error.message : String(error)
      );
    }

    if (!check.ok) {
      attempts.push({ attempt, violations: check.violations });
      feedback = check.violations;
      continue;
    }

    attempts.push({ attempt, violations: [] });
    const provenance: KitShotImageProvenance = {
      jobId: request.jobId,
      plan: plan.provenance,
      format: request.format,
      imageModelId: pin.imageModelId,
      size: pin.size,
      checkModelId: pin.checkModelId,
      promptSha256: createHash('sha256').update(prompt, 'utf8').digest('hex'),
      retouch: retouch
        ? {
            elementId: retouch.id,
            version: retouch.version,
            digest: retouch.digest,
            styleId: WHITE_SPACE_STYLE_ID,
            styleVersion: getRetouchStyleVersion(),
          }
        : null,
      attempt,
      imageSha256: check.sha256,
      width: check.width,
      height: check.height,
      subjectBox: check.subjectBox,
      generatedAt: now().toISOString(),
    };
    const saved = await deps.store.savePassing({
      ownerId: request.kit.ownerId,
      image,
      provenance,
    });
    return {
      status: 'passed',
      url: saved.url,
      provenance,
      attempts,
      estimatedUsd,
    };
  }

  return fail(
    'kit-check-failed',
    `${KIT_SHOT_MAX_ATTEMPTS} attempts failed the kit check`
  );
}

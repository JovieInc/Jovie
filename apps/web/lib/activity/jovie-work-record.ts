import { z } from 'zod';
import type { ProofBriefEvidenceKind } from '@/lib/proof-briefs/contract';
import type { JovieWorkItem, JovieWorkSource } from './jovie-work-feed';

/** The record a piece of Jovie Work carries (JOV-16929). Pure module. */

export const JOVIE_WORK_RESULTS = [
  'win',
  'changed',
  'no_change',
  'worse',
  'waiting',
  'cant_tell',
] as const;
export type JovieWorkResult = (typeof JOVIE_WORK_RESULTS)[number];

export type JovieWorkStepStatus = 'done' | 'failed' | 'blocked';

/** Feed id prefixes, plus `growth` for a step no other table records. */
export const JOVIE_WORK_RECORD_SOURCES = {
  workflow: 'workflow_run',
  agent: 'agent_run',
  action: 'suggested_action',
  retouch: 'retouch_job',
  merch: 'merch_fulfillment',
  metadata: 'metadata_submission',
  notification: 'fan_notification',
  growth: 'growth_step',
} as const satisfies Record<string, JovieWorkSource | 'growth_step'>;

const EVIDENCE_KINDS = [
  'execution',
  'observation',
  'causal',
] as const satisfies readonly ProofBriefEvidenceKind[];

const instant = z.string().datetime({ offset: true });
const text = z.string().trim().min(1).max(2000);

const measurementSchema = z
  .object({
    value: z.union([z.number().finite(), text]),
    method: text,
    source: text,
    measuredAt: instant,
    kind: z.enum(EVIDENCE_KINDS),
  })
  .strict();
export type JovieWorkMeasurement = z.infer<typeof measurementSchema>;

const checkSchema = z
  .object({
    checkedAt: instant,
    source: text,
    /** Whether each of the three tries was right. */
    tries: z.tuple([z.boolean(), z.boolean(), z.boolean()]),
  })
  .strict();

/** What the JOV-9632 build order asks for before anything is called a win. */
const winProofSchema = z
  .object({
    methodWrittenAt: instant,
    beforeChecks: z.array(checkSchema),
    /** Half the fixes go out now and half at least two weeks later. */
    split: z
      .object({
        pickedAtRandomAt: instant,
        firstHalfFixedAt: instant,
        secondHalfFixedAt: instant,
        half: z.enum(['first', 'second']),
      })
      .strict(),
    afterChecks: z.array(
      checkSchema.extend({ quotesFixedPage: z.boolean() }).strict()
    ),
    /** The check that nothing else explains the change. */
    nothingElseExplainsIt: z
      .object({
        kind: z.literal('causal' satisfies ProofBriefEvidenceKind),
        source: text,
        checkedAt: instant,
      })
      .strict(),
  })
  .strict();
export type JovieWorkWinProof = z.infer<typeof winProofSchema>;

export const jovieWorkRecordInputSchema = z
  .object({
    creatorProfileId: z.string().uuid(),
    workItemId: z
      .string()
      .max(200)
      .refine(
        id =>
          Object.hasOwn(JOVIE_WORK_RECORD_SOURCES, id.split(':')[0] ?? '') &&
          /^[a-z]+:\S+$/.test(id),
        'Unknown work item id'
      ),
    title: text,
    stepStatus: z.enum(['done', 'failed', 'blocked']),
    why: text,
    approvalItemId: z.string().uuid().nullish(),
    before: measurementSchema.nullish(),
    after: measurementSchema.nullish(),
    /** Which way a number has to move to be better. */
    betterWhen: z.enum(['higher', 'lower']).nullish(),
    measureDueAt: instant.nullish(),
    winProof: winProofSchema.nullish(),
  })
  .strict();
export type JovieWorkRecordInput = z.infer<typeof jovieWorkRecordInputSchema>;

const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
const ms = (value: string) => Date.parse(value);

function provesWin(
  proof: JovieWorkWinProof,
  before: JovieWorkMeasurement,
  after: JovieWorkMeasurement,
  now: Date
): boolean {
  const { split, beforeChecks, afterChecks } = proof;
  const fixedAt = ms(
    split.half === 'first' ? split.firstHalfFixedAt : split.secondHalfFixedAt
  );
  const beforeTimes = beforeChecks.map(check => ms(check.checkedAt));
  const afterTimes = afterChecks.map(check => ms(check.checkedAt));
  const beforeDays = new Set(
    beforeTimes.map(time => new Date(time).toISOString().slice(0, 10))
  );
  const lastAfter = Math.max(...afterTimes);
  const reviewedAt = ms(proof.nothingElseExplainsIt.checkedAt);

  return (
    beforeDays.size >= 2 &&
    beforeChecks.every(check => check.tries.every(right => !right)) &&
    ms(proof.methodWrittenAt) < Math.min(...beforeTimes) &&
    Math.max(...beforeTimes) < fixedAt &&
    ms(before.measuredAt) < fixedAt &&
    ms(split.pickedAtRandomAt) <= ms(split.firstHalfFixedAt) &&
    ms(split.secondHalfFixedAt) - ms(split.firstHalfFixedAt) >= TWO_WEEKS_MS &&
    ms(after.measuredAt) > fixedAt &&
    afterTimes.length >= 2 &&
    Math.min(...afterTimes) > fixedAt &&
    lastAfter - Math.min(...afterTimes) >= TWO_WEEKS_MS &&
    afterChecks.every(
      check => check.quotesFixedPage && check.tries.every(Boolean)
    ) &&
    reviewedAt >= lastAfter &&
    reviewedAt <= now.getTime()
  );
}

/**
 * The one result, always worked out from the evidence and never passed in.
 * Better without the full win proof is `changed`.
 */
export function decideJovieWorkResult(
  input: Pick<
    JovieWorkRecordInput,
    | 'stepStatus'
    | 'before'
    | 'after'
    | 'betterWhen'
    | 'measureDueAt'
    | 'winProof'
  >,
  now: Date
): JovieWorkResult {
  const { before, after, betterWhen, winProof } = input;
  if (input.stepStatus !== 'done' || !before || before.kind === 'execution') {
    return 'cant_tell';
  }
  if (!after) {
    return input.measureDueAt && ms(input.measureDueAt) > now.getTime()
      ? 'waiting'
      : 'cant_tell';
  }
  if (
    after.kind === 'execution' ||
    before.method !== after.method ||
    typeof before.value !== typeof after.value ||
    ms(after.measuredAt) <= ms(before.measuredAt) ||
    ms(after.measuredAt) > now.getTime()
  ) {
    return 'cant_tell';
  }
  if (before.value === after.value) return 'no_change';
  if (
    !betterWhen ||
    typeof before.value !== 'number' ||
    typeof after.value !== 'number'
  ) {
    return 'changed';
  }
  if (after.value > before.value !== (betterWhen === 'higher')) return 'worse';
  return winProof && provesWin(winProof, before, after, now)
    ? 'win'
    : 'changed';
}

export type JovieWorkApproval =
  | {
      readonly status: 'approved' | 'declined';
      /** Null when the approval event does not name the person. */
      readonly by: {
        readonly userId: string;
        readonly name: string | null;
      } | null;
      readonly at: string;
      readonly label: string;
    }
  | { readonly status: 'none'; readonly label: 'No approval on record' };

export interface JovieWorkRecordEntry {
  readonly revision: number;
  readonly recordedAt: string;
  readonly stepStatus: JovieWorkStepStatus;
  readonly why: string;
  readonly approval: JovieWorkApproval;
  readonly before: JovieWorkMeasurement | null;
  readonly after: JovieWorkMeasurement | null;
  readonly measureDueAt: string | null;
  readonly result: JovieWorkResult;
}

export interface JovieWorkRecord extends JovieWorkRecordEntry {
  /** Entries this one corrected, newest first. */
  readonly earlier: readonly JovieWorkRecordEntry[];
}

export type JovieWorkItemWithRecord = Omit<JovieWorkItem, 'source'> & {
  readonly source: JovieWorkSource | 'growth_step';
  /** Null when nothing was recorded for this work. */
  readonly record: JovieWorkRecord | null;
};

export interface JovieWorkRecordFeed {
  readonly items: readonly JovieWorkItemWithRecord[];
  /** How many recorded pieces of work ended each way, whatever the filter. */
  readonly results: Readonly<Record<JovieWorkResult, number>>;
}

/**
 * Inbox item for one release-to-revenue distribution draft
 * (`customer.release-draft` on `jovie.approval/v1`, JOV-17922).
 *
 * The artist sees exactly what goes out, where and to roughly how many fans,
 * and, when an approval was held, why nothing was sent and what to do next.
 *
 * Pure module: shared by server, web client and tests.
 */

import { z } from 'zod';

import {
  RELEASE_DRAFT_HOLD_CODES,
  type ReleaseDraftSendState,
} from './release-draft-steps';

export {
  RELEASE_DRAFT_HOLD_CODES,
  RELEASE_DRAFT_SEND_CONFIRMATION,
  type ReleaseDraftHoldCode,
  type ReleaseDraftSendState,
  type ReleaseDraftStep,
  releaseDraftSendState,
  releaseDraftSendStatusText,
  releaseDraftSteps,
} from './release-draft-steps';

const holdSchema = z.object({
  code: z.enum(RELEASE_DRAFT_HOLD_CODES),
  reason: z.string().min(1),
  checkedAt: z.string(),
  /** `approval`: an approve call held it. `precheck`: found when the item opened. */
  source: z.enum(['approval', 'precheck']),
});

export const releaseDraftPayloadSchema = z.object({
  runId: z.string().min(1),
  draftId: z.string().min(1),
  releaseTitle: z.string(),
  channel: z.enum(['social_post', 'sms']),
  platform: z.enum(['instagram', 'tiktok', 'sms']),
  body: z.string(),
  /** Consented fans a text would reach, capped at one send; null when unknown. */
  approxRecipients: z.number().int().nonnegative().nullable(),
  hold: holdSchema.nullable(),
  editHref: z.string().startsWith('/app/'),
});

export type ReleaseDraftPayload = z.infer<typeof releaseDraftPayloadSchema>;
export type ReleaseDraftHold = NonNullable<ReleaseDraftPayload['hold']>;

/** A queue item as the web inbox renders it; payload already validated. */
export interface ReleaseDraftInboxItem {
  readonly id: string;
  readonly revision: string;
  readonly title: string;
  readonly facts: readonly string[];
  readonly payload: ReleaseDraftPayload;
  /** Set once the draft was answered: the card shows the send, not a retry. */
  readonly send: Exclude<ReleaseDraftSendState, { kind: 'unsent' }> | null;
}

export function releaseDraftSourceRef(runId: string, draftId: string): string {
  return `${runId}:${draftId}`;
}

export function parseReleaseDraftSourceRef(
  sourceRef: string
): { readonly runId: string; readonly draftId: string } | null {
  const separator = sourceRef.indexOf(':');
  if (separator <= 0 || separator === sourceRef.length - 1) return null;
  return {
    runId: sourceRef.slice(0, separator),
    draftId: sourceRef.slice(separator + 1),
  };
}

/** A send notice is informational. Only a deliverable text can ask for Yes. */
export function isReleaseDraftActionable(value: unknown): boolean {
  const result = releaseDraftPayloadSchema.safeParse(value);
  if (!result.success) return false;
  const { channel, platform, approxRecipients, hold } = result.data;
  return (
    hold?.code === 'send-unconfirmed' ||
    (channel === 'sms' &&
      platform === 'sms' &&
      (approxRecipients ?? 0) > 0 &&
      hold?.code !== 'drafted-before-checks')
  );
}

export interface ManualDraft {
  platform: string;
  body: string;
  reason: string;
}

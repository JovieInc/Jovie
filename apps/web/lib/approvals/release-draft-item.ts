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

/** Accept content an SMS draft requires: the artist confirmed the send. */
export const RELEASE_DRAFT_SEND_CONFIRMATION = 'send' as const;

export const RELEASE_DRAFT_HOLD_CODES = [
  'link-broken',
  'link-unchecked',
  'timing-out-of-date',
  'release-missing',
  'drafted-before-checks',
] as const;
export type ReleaseDraftHoldCode = (typeof RELEASE_DRAFT_HOLD_CODES)[number];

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
}

export type ReleaseDraftStep = 'approve' | 'retry' | 'edit' | 'reject';

/**
 * What the artist can do next, most useful first. A link problem may clear
 * on its own, so trying again leads; a timing or catalog problem means the
 * words are wrong, so rejecting leads. A draft written before these checks
 * existed can only be rejected.
 */
export function releaseDraftSteps(
  hold: Pick<ReleaseDraftHold, 'code'> | null
): readonly ReleaseDraftStep[] {
  if (!hold) return ['approve', 'edit', 'reject'];
  switch (hold.code) {
    case 'link-broken':
    case 'link-unchecked':
      return ['retry', 'edit', 'reject'];
    case 'timing-out-of-date':
    case 'release-missing':
      return ['reject', 'edit', 'retry'];
    case 'drafted-before-checks':
      return ['reject'];
  }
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

/**
 * The one shared write path for sourced people (JOV-17532).
 *
 * Any agent or founder flow that sources people for outreach (fundraising,
 * launch, hiring, a feature) calls `upsertSourcedPeople`: it upserts each
 * person by the canonical dedupe key, then adds purpose and source tags. It is
 * idempotent and never sends anything to anyone.
 */

import {
  contactDedupeKey,
  normalizeEmail,
  normalizeHandle,
} from '@/lib/contacts/lifecycle';
import {
  type ContactSegment,
  mergeTags,
  normalizePurposeTags,
  normalizeSourceTags,
} from '@/lib/contacts/tags';

export const SOURCED_PEOPLE_BATCH_LIMIT = 500;
const MAX_TEXT = 320;

export interface SourcedPersonInput {
  email?: string | null;
  handle?: string | null;
  displayName?: string | null;
  purposeTags: readonly string[];
  sourceTags: readonly string[];
  /** Last interaction with this person (ISO timestamp), if known. */
  lastInteractionAt?: string | null;
}

export interface PreparedSourcedPerson {
  dedupeKey: string;
  emailNormalized: string | null;
  primaryHandle: string | null;
  displayName: string | null;
  purposeTags: string[];
  sourceTags: string[];
  segment: ContactSegment;
  lastInteractionAt: Date | null;
}

export type SourcedPersonRejection =
  | 'missing_identity'
  | 'invalid_purpose_tags'
  | 'invalid_source_tags'
  | 'invalid_field';

export interface PreparedSourcedPeople {
  people: PreparedSourcedPerson[];
  rejected: { index: number; reason: SourcedPersonRejection }[];
}

/** New people are network unless sourced as customers. */
export function segmentForPurposeTags(
  purposeTags: readonly string[]
): ContactSegment {
  return purposeTags.includes('customer') ? 'customer' : 'network';
}

function optionalText(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'string' || value.length > MAX_TEXT) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function optionalDate(value: unknown): Date | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'string') return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Validate and merge inputs by dedupe key so one batch writes each person once.
 * Pure: the dedupe eval runs against this function.
 */
export function prepareSourcedPeople(
  inputs: readonly SourcedPersonInput[]
): PreparedSourcedPeople {
  const byKey = new Map<string, PreparedSourcedPerson>();
  const rejected: PreparedSourcedPeople['rejected'] = [];

  inputs.forEach((input, index) => {
    if (typeof input !== 'object' || input === null) {
      rejected.push({ index, reason: 'invalid_field' });
      return;
    }
    const email = optionalText(input.email);
    const handle = optionalText(input.handle);
    const displayName = optionalText(input.displayName);
    const lastInteractionAt = optionalDate(input.lastInteractionAt);
    if (
      email === undefined ||
      handle === undefined ||
      displayName === undefined ||
      lastInteractionAt === undefined
    ) {
      rejected.push({ index, reason: 'invalid_field' });
      return;
    }
    const dedupeKey = contactDedupeKey({ email, handle });
    if (!dedupeKey) {
      rejected.push({ index, reason: 'missing_identity' });
      return;
    }
    const purposeTags = Array.isArray(input.purposeTags)
      ? normalizePurposeTags(input.purposeTags)
      : null;
    if (!purposeTags?.length) {
      rejected.push({ index, reason: 'invalid_purpose_tags' });
      return;
    }
    const sourceTags = Array.isArray(input.sourceTags)
      ? normalizeSourceTags(input.sourceTags)
      : null;
    if (!sourceTags?.length) {
      rejected.push({ index, reason: 'invalid_source_tags' });
      return;
    }

    const existing = byKey.get(dedupeKey);
    if (!existing) {
      byKey.set(dedupeKey, {
        dedupeKey,
        emailNormalized: normalizeEmail(email),
        primaryHandle: normalizeHandle(handle),
        displayName,
        purposeTags,
        sourceTags,
        segment: segmentForPurposeTags(purposeTags),
        lastInteractionAt,
      });
      return;
    }
    const mergedPurpose = mergeTags(existing.purposeTags, purposeTags);
    byKey.set(dedupeKey, {
      ...existing,
      emailNormalized: existing.emailNormalized ?? normalizeEmail(email),
      primaryHandle: existing.primaryHandle ?? normalizeHandle(handle),
      displayName: existing.displayName ?? displayName,
      purposeTags: mergedPurpose,
      sourceTags: mergeTags(existing.sourceTags, sourceTags),
      segment: segmentForPurposeTags(mergedPurpose),
      lastInteractionAt:
        existing.lastInteractionAt &&
        (!lastInteractionAt || existing.lastInteractionAt >= lastInteractionAt)
          ? existing.lastInteractionAt
          : lastInteractionAt,
    });
  });

  return { people: [...byKey.values()], rejected };
}

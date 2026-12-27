import { randomUUID } from 'node:crypto';
import { sql as drizzleSql } from 'drizzle-orm';
import { audienceMemberInProfile } from '@/lib/audience/member-scope';
import type { DbOrTransaction } from '@/lib/db';
import { audienceActions, audienceMembers } from '@/lib/db/schema/analytics';
import { getAudienceEventSentenceText } from './activity-grammar';
import type {
  AudienceEventConfidence,
  AudienceEventType,
  AudienceObjectType,
  AudienceSourceType,
} from './activity-types';
import { isRecentSourceScanDuplicate } from './source-links';

const DEFAULT_DUPLICATE_WINDOW_MS = 10_000;

export interface RecordAudienceEventInput {
  readonly creatorProfileId: string;
  readonly audienceMemberId: string;
  readonly eventType: AudienceEventType;
  readonly verb?: string | null;
  readonly confidence?: AudienceEventConfidence;
  readonly sourceKind?: AudienceSourceType | null;
  readonly sourceLabel?: string | null;
  readonly sourceLinkId?: string | null;
  readonly objectType?: AudienceObjectType | null;
  readonly objectId?: string | null;
  readonly objectLabel?: string | null;
  readonly clickEventId?: string | null;
  readonly platform?: string | null;
  readonly properties?: Record<string, unknown>;
  readonly context?: Record<string, unknown>;
  readonly timestamp?: Date;
  readonly duplicateWindowMs?: number;
}

export interface RecordAudienceEventOptions {
  readonly eventId?: string;
  readonly includeLatestActionLabel?: boolean;
}

function compactActionProjection(
  input: RecordAudienceEventInput,
  label: string,
  eventId: string,
  timestamp: Date
) {
  const sourceLinkCode =
    typeof input.properties?.code === 'string'
      ? input.properties.code
      : undefined;

  return {
    eventId,
    label,
    eventType: input.eventType,
    verb: input.verb ?? undefined,
    confidence: input.confidence ?? 'observed',
    sourceKind: input.sourceKind ?? undefined,
    sourceLabel: input.sourceLabel ?? undefined,
    sourceLinkId: input.sourceLinkId ?? undefined,
    sourceLinkCode,
    objectType: input.objectType ?? undefined,
    objectId: input.objectId ?? undefined,
    objectLabel: input.objectLabel ?? undefined,
    platform: input.platform ?? undefined,
    properties: input.properties ?? undefined,
    context: input.context ?? undefined,
    timestamp: timestamp.toISOString(),
  };
}

export async function recordAudienceEvent(
  tx: DbOrTransaction,
  input: RecordAudienceEventInput,
  options: RecordAudienceEventOptions = {}
): Promise<void> {
  const now = input.timestamp ?? new Date();
  if (input.eventType === 'source_scanned' && input.sourceLinkId) {
    await tx.execute(
      drizzleSql`SELECT pg_advisory_xact_lock(hashtext(${input.audienceMemberId}), hashtext(${input.sourceLinkId}))`
    );

    const duplicateWindowMs =
      input.duplicateWindowMs ?? DEFAULT_DUPLICATE_WINDOW_MS;
    const isDuplicate = await isRecentSourceScanDuplicate(tx, {
      audienceMemberId: input.audienceMemberId,
      sourceLinkId: input.sourceLinkId,
      since: new Date(now.getTime() - duplicateWindowMs),
    });

    if (isDuplicate) return;
  }

  const label =
    getAudienceEventSentenceText({
      eventType: input.eventType,
      verb: input.verb,
      confidence: input.confidence,
      sourceKind: input.sourceKind,
      sourceLabel: input.sourceLabel,
      objectType: input.objectType,
      objectId: input.objectId,
      objectLabel: input.objectLabel,
      platform: input.platform,
      properties: input.properties,
      context: input.context,
    }) ?? 'Someone Interacted';

  const eventId = options.eventId ?? randomUUID();
  await tx.insert(audienceActions).values({
    id: eventId,
    creatorProfileId: input.creatorProfileId,
    audienceMemberId: input.audienceMemberId,
    label,
    platform: input.platform ?? null,
    eventType: input.eventType,
    verb: input.verb ?? null,
    confidence: input.confidence ?? 'observed',
    sourceKind: input.sourceKind ?? null,
    sourceLabel: input.sourceLabel ?? null,
    sourceLinkId: input.sourceLinkId ?? null,
    objectType: input.objectType ?? null,
    objectId: input.objectId ?? null,
    objectLabel: input.objectLabel ?? null,
    clickEventId: input.clickEventId ?? null,
    properties: input.properties ?? {},
    context: input.context ?? {},
    timestamp: now,
  });
  const compactActionJson = JSON.stringify(
    compactActionProjection(input, label, eventId, now)
  );

  await tx
    .update(audienceMembers)
    .set({
      latestActions: drizzleSql`(
        SELECT COALESCE(jsonb_agg(entry.value ORDER BY entry.ordinality), '[]'::jsonb)
        FROM (
          SELECT value, ordinality
          FROM jsonb_array_elements(
            jsonb_build_array(${drizzleSql`${compactActionJson}::jsonb`}) ||
            COALESCE(${audienceMembers.latestActions}, '[]'::jsonb)
          ) WITH ORDINALITY AS item(value, ordinality)
          ORDER BY ordinality
          LIMIT 5
        ) AS entry
      )`,
      ...(options.includeLatestActionLabel === false
        ? {}
        : { latestActionLabel: label }),
      lastSeenAt: now,
      updatedAt: now,
    })
    .where(
      audienceMemberInProfile(input.audienceMemberId, input.creatorProfileId)
    );
}

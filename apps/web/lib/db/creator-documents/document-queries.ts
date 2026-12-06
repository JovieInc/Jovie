import {
  and,
  asc,
  desc,
  sql as drizzleSql,
  eq,
  exists,
  lt,
  or,
} from 'drizzle-orm';
import type {
  CreatorDocumentListItem,
  CreatorDocumentPage,
} from '@/lib/creator-documents/types';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import {
  creatorDocumentRevisions,
  creatorDocuments,
} from '@/lib/db/schema/creator-documents';

import { decodeDocumentCursor, encodeDocumentCursor } from './document-cursor';

const CREATOR_DOCUMENT_PAGE_SIZE = 50;

// The public capture schema limits keys to 200 characters. Keep the system
// key outside that namespace and use the existing profile-scoped unique index.
export const VOICE_AND_BRAND_KEY = 'system:voice-and-brand:'.padEnd(201, ':');

export async function listCreatorDocuments(
  creatorProfileId: string,
  options: {
    readonly cursor?: string | null;
    readonly documentId?: string;
    readonly voiceAndBrand?: true;
  } = {}
): Promise<CreatorDocumentPage> {
  const cursor = decodeDocumentCursor(options.cursor);
  if (options.cursor && !cursor) {
    throw new Error('Invalid creator document cursor');
  }
  const rows = await db
    .select({
      id: creatorDocuments.id,
      title: creatorDocuments.title,
      kind: creatorDocuments.kind,
      isVoiceAndBrand: drizzleSql<boolean>`${creatorDocuments.captureIdempotencyKey} = ${VOICE_AND_BRAND_KEY}`,
      stage: creatorDocuments.stage,
      releaseId: creatorDocuments.releaseId,
      currentRevision: creatorDocuments.currentRevision,
      content: creatorDocumentRevisions.content,
      plainText: creatorDocumentRevisions.plainText,
      updatedAt: creatorDocuments.updatedAt,
      createdAtCursor: drizzleSql<string>`${creatorDocuments.createdAt}::text`,
    })
    .from(creatorDocuments)
    .innerJoin(
      creatorDocumentRevisions,
      and(
        eq(creatorDocumentRevisions.documentId, creatorDocuments.id),
        eq(creatorDocumentRevisions.revision, creatorDocuments.currentRevision)
      )
    )
    .where(
      and(
        eq(creatorDocuments.creatorProfileId, creatorProfileId),
        options.documentId
          ? eq(creatorDocuments.id, options.documentId)
          : options.voiceAndBrand
            ? eq(creatorDocuments.captureIdempotencyKey, VOICE_AND_BRAND_KEY)
            : drizzleSql`${creatorDocuments.captureIdempotencyKey} is distinct from ${VOICE_AND_BRAND_KEY}`,
        cursor
          ? or(
              drizzleSql`${creatorDocuments.createdAt} < ${cursor.createdAt}::timestamptz`,
              and(
                drizzleSql`${creatorDocuments.createdAt} = ${cursor.createdAt}::timestamptz`,
                lt(creatorDocuments.id, cursor.id)
              )
            )
          : undefined
      )
    )
    .orderBy(desc(creatorDocuments.createdAt), desc(creatorDocuments.id))
    .limit(CREATOR_DOCUMENT_PAGE_SIZE + 1);

  const pageRows = rows.slice(0, CREATOR_DOCUMENT_PAGE_SIZE);
  const documents: CreatorDocumentListItem[] = pageRows.map(
    ({ createdAtCursor: _createdAtCursor, isVoiceAndBrand, ...row }) => ({
      ...row,
      ...(isVoiceAndBrand && { isVoiceAndBrand: true as const }),
      updatedAt: row.updatedAt.toISOString(),
    })
  );
  const last = pageRows.at(-1);
  return {
    documents,
    nextCursor:
      rows.length > CREATOR_DOCUMENT_PAGE_SIZE && last
        ? encodeDocumentCursor(last)
        : null,
  };
}

export function listCreatorDocumentReleases(creatorProfileId: string) {
  return db
    .select({ id: discogReleases.id, title: discogReleases.title })
    .from(discogReleases)
    .where(eq(discogReleases.creatorProfileId, creatorProfileId))
    .orderBy(asc(discogReleases.title), asc(discogReleases.id));
}

export function listReleaseDocuments(
  creatorProfileId: string,
  releaseId: string
) {
  return db
    .select({
      id: creatorDocuments.id,
      title: creatorDocuments.title,
      kind: creatorDocuments.kind,
      stage: creatorDocuments.stage,
    })
    .from(creatorDocuments)
    .innerJoin(
      discogReleases,
      eq(creatorDocuments.releaseId, discogReleases.id)
    )
    .where(
      and(
        eq(creatorDocuments.creatorProfileId, creatorProfileId),
        eq(discogReleases.creatorProfileId, creatorProfileId),
        eq(discogReleases.id, releaseId)
      )
    )
    .orderBy(desc(creatorDocuments.createdAt), desc(creatorDocuments.id));
}

export async function setCreatorDocumentRelease(input: {
  creatorProfileId: string;
  documentId: string;
  releaseId: string | null;
}): Promise<boolean> {
  const { creatorProfileId, documentId, releaseId } = input;
  const ownedRelease =
    releaseId === null
      ? undefined
      : db
          .select({ id: discogReleases.id })
          .from(discogReleases)
          .where(
            and(
              eq(discogReleases.id, releaseId),
              eq(discogReleases.creatorProfileId, creatorProfileId)
            )
          );
  const rows = await db
    .update(creatorDocuments)
    .set({ releaseId })
    .where(
      and(
        eq(creatorDocuments.id, documentId),
        eq(creatorDocuments.creatorProfileId, creatorProfileId),
        ownedRelease && exists(ownedRelease)
      )
    )
    .returning({ id: creatorDocuments.id });
  return rows.length > 0;
}

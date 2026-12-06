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
import { isCanonicalUuid } from '@/lib/auth/profile-access';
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

const CREATOR_DOCUMENT_PAGE_SIZE = 50;

function encodeDocumentCursor(input: {
  readonly createdAtCursor: string;
  readonly id: string;
}) {
  return Buffer.from(
    JSON.stringify({ createdAt: input.createdAtCursor, id: input.id })
  ).toString('base64url');
}

function decodeDocumentCursor(cursor: string | null | undefined) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as {
      createdAt?: unknown;
      id?: unknown;
    };
    const createdAt = String(parsed.createdAt);
    if (
      Number.isNaN(new Date(createdAt).getTime()) ||
      typeof parsed.id !== 'string' ||
      !isCanonicalUuid(parsed.id)
    ) {
      return null;
    }
    return { createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

export async function listCreatorDocuments(
  creatorProfileId: string,
  options: {
    readonly cursor?: string | null;
    readonly documentId?: string;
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
          : undefined,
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
    ({ createdAtCursor: _createdAtCursor, ...row }) => ({
      ...row,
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

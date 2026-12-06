import { and, desc, eq, lt } from 'drizzle-orm';
import type { CreatorDocumentHistoryPage } from '@/lib/creator-documents/types';
import { db } from '@/lib/db';
import {
  creatorDocumentRevisions,
  creatorDocuments,
} from '@/lib/db/schema/creator-documents';
import { saveCreatorDocumentRevision } from './store';

const HISTORY_PAGE_SIZE = 30;

export async function listCreatorDocumentHistory(input: {
  readonly creatorProfileId: string;
  readonly documentId: string;
  readonly beforeRevision?: number;
}): Promise<CreatorDocumentHistoryPage> {
  const rows = await db
    .select({
      revision: creatorDocumentRevisions.revision,
      title: creatorDocumentRevisions.title,
      authorKind: creatorDocumentRevisions.authorKind,
      createdAt: creatorDocumentRevisions.createdAt,
    })
    .from(creatorDocumentRevisions)
    .innerJoin(
      creatorDocuments,
      eq(creatorDocuments.id, creatorDocumentRevisions.documentId)
    )
    .where(
      and(
        eq(creatorDocuments.creatorProfileId, input.creatorProfileId),
        eq(creatorDocuments.id, input.documentId),
        input.beforeRevision === undefined
          ? undefined
          : lt(creatorDocumentRevisions.revision, input.beforeRevision)
      )
    )
    .orderBy(desc(creatorDocumentRevisions.revision))
    .limit(HISTORY_PAGE_SIZE + 1);
  const revisions = rows.slice(0, HISTORY_PAGE_SIZE).map(row => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
  }));
  return {
    revisions,
    nextBefore:
      rows.length > HISTORY_PAGE_SIZE
        ? (revisions.at(-1)?.revision ?? null)
        : null,
  };
}

export async function restoreCreatorDocumentRevision(input: {
  readonly creatorProfileId: string;
  readonly userId: string;
  readonly documentId: string;
  readonly expectedRevision: number;
  readonly restoreRevision: number;
}) {
  // Historical rows are immutable. The save still compares against the head
  // the creator saw, so an edit between these statements cannot be overwritten.
  const [snapshot] = await db
    .select({
      title: creatorDocumentRevisions.title,
      kind: creatorDocumentRevisions.kind,
      content: creatorDocumentRevisions.content,
      plainText: creatorDocumentRevisions.plainText,
    })
    .from(creatorDocumentRevisions)
    .innerJoin(
      creatorDocuments,
      eq(creatorDocuments.id, creatorDocumentRevisions.documentId)
    )
    .where(
      and(
        eq(creatorDocuments.creatorProfileId, input.creatorProfileId),
        eq(creatorDocuments.id, input.documentId),
        eq(creatorDocumentRevisions.revision, input.restoreRevision)
      )
    )
    .limit(1);
  if (!snapshot) return null;
  const revision = await saveCreatorDocumentRevision({ ...input, ...snapshot });
  return { ...snapshot, revision };
}

import { and, desc, eq } from 'drizzle-orm';
import { isCanonicalUuid } from '@/lib/auth/profile-access';
import { db } from '@/lib/db';
import {
  creatorDocumentRevisions,
  creatorDocuments,
} from '@/lib/db/schema/creator-documents';

export interface CreatorDocumentRevisionSummary {
  readonly revision: number;
  readonly title: string;
  readonly createdAt: string;
}

/** Version strip data: metadata only (no content), newest first. */
export async function listCreatorDocumentRevisions(
  creatorProfileId: string,
  documentId: string
): Promise<CreatorDocumentRevisionSummary[]> {
  if (!isCanonicalUuid(documentId)) return [];
  const rows = await db
    .select({
      revision: creatorDocumentRevisions.revision,
      title: creatorDocumentRevisions.title,
      createdAt: creatorDocumentRevisions.createdAt,
    })
    .from(creatorDocumentRevisions)
    .innerJoin(
      creatorDocuments,
      eq(creatorDocuments.id, creatorDocumentRevisions.documentId)
    )
    .where(
      and(
        eq(creatorDocumentRevisions.documentId, documentId),
        eq(creatorDocuments.creatorProfileId, creatorProfileId)
      )
    )
    .orderBy(desc(creatorDocumentRevisions.revision))
    .limit(50);
  return rows.map(row => ({
    revision: row.revision,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
  }));
}

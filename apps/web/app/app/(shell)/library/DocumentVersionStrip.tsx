'use client';

import { useQuery } from '@tanstack/react-query';
import { STANDARD_CACHE } from '@/lib/queries';
import { formatTimeAgo } from '@/lib/utils/date-formatting';

export interface RevisionSummary {
  readonly revision: number;
  readonly title: string;
  readonly createdAt: string;
}

/** Cache key for one document's revision history at a given head revision. */
export function documentRevisionsQueryKey(
  documentId: string,
  currentRevision: number
) {
  return [
    'library',
    'document-revisions',
    documentId,
    currentRevision,
  ] as const;
}

/**
 * Version strip over the existing revision history. Read-only: it lists the
 * revisions that exist and marks the current one. It renders nothing for a
 * first revision or when the history can't be loaded, never a placeholder.
 */
export function DocumentVersionStrip({
  documentId,
  currentRevision,
}: Readonly<{ documentId: string; currentRevision: number }>) {
  const { data: revisions = [] } = useQuery({
    queryKey: documentRevisionsQueryKey(documentId, currentRevision),
    ...STANDARD_CACHE,
    enabled: currentRevision >= 2,
    queryFn: async ({ signal }): Promise<readonly RevisionSummary[]> => {
      const response = await fetch(
        `/api/library/documents/${encodeURIComponent(documentId)}/revisions`,
        { cache: 'no-store', signal }
      );
      if (!response.ok) return [];
      const body = (await response.json()) as {
        revisions?: RevisionSummary[];
      };
      return body.revisions ?? [];
    },
  });

  if (revisions.length < 2) return null;

  return (
    <ol
      aria-label='Version History'
      data-testid='document-version-strip'
      className='flex gap-1.5 overflow-x-auto pb-1 text-2xs'
    >
      {revisions.map(item => (
        <li
          key={item.revision}
          aria-current={item.revision === currentRevision ? 'step' : undefined}
          className={
            item.revision === currentRevision
              ? 'shrink-0 rounded-full border border-subtle bg-surface-1 px-2 py-0.5 text-primary-token'
              : 'shrink-0 rounded-full px-2 py-0.5 text-tertiary-token'
          }
        >
          <span className='tabular-nums'>R{item.revision}</span>{' '}
          <span>{formatTimeAgo(item.createdAt)}</span>
        </li>
      ))}
    </ol>
  );
}

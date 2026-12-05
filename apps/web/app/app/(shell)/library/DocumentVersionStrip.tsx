'use client';

import { useEffect, useState } from 'react';
import { formatTimeAgo } from '@/lib/utils/date-formatting';

interface RevisionSummary {
  readonly revision: number;
  readonly title: string;
  readonly createdAt: string;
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
  const [revisions, setRevisions] = useState<readonly RevisionSummary[]>([]);

  useEffect(() => {
    if (currentRevision < 2) {
      setRevisions([]);
      return;
    }
    const controller = new AbortController();
    fetch(
      `/api/library/documents/${encodeURIComponent(documentId)}/revisions`,
      {
        cache: 'no-store',
        signal: controller.signal,
      }
    )
      .then(response =>
        response.ok
          ? (response.json() as Promise<{ revisions?: RevisionSummary[] }>)
          : null
      )
      .then(body => {
        if (!controller.signal.aborted) setRevisions(body?.revisions ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRevisions([]);
      });
    return () => controller.abort();
  }, [documentId, currentRevision]);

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

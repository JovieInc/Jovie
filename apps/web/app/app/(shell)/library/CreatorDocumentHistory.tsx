'use client';

import { Button } from '@jovie/ui';
import { useCallback, useEffect, useState } from 'react';
import type { CreatorDocumentHistoryPage } from '@/lib/creator-documents/types';

const authors = {
  creator: 'Creator',
  jovie: 'Jovie',
  automation: 'Automation',
} as const;

export function CreatorDocumentHistory({
  documentId,
  currentRevision,
  restoreDisabled,
  onRestore,
  onBack,
}: Readonly<{
  documentId: string;
  currentRevision: number;
  restoreDisabled: boolean;
  onRestore: (revision: number) => Promise<void>;
  onBack: () => void;
}>) {
  const [page, setPage] = useState<CreatorDocumentHistoryPage>({
    revisions: [],
    nextBefore: null,
  });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const dateFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const load = useCallback(
    async (before: number | null, signal?: AbortSignal) => {
      setLoading(true);
      setFailed(false);
      try {
        const query = before === null ? '' : `?before=${before}`;
        const response = await fetch(
          `/api/library/documents/${documentId}/history${query}`,
          { signal }
        );
        if (!response.ok) throw new Error('History unavailable');
        const result: CreatorDocumentHistoryPage = await response.json();
        if (signal?.aborted) return;
        setPage(previous => ({
          ...result,
          revisions:
            before === null
              ? result.revisions
              : [...previous.revisions, ...result.revisions],
        }));
      } catch {
        if (!signal?.aborted) setFailed(true);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [documentId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(null, controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <section
      aria-label='Version History'
      className='flex min-w-0 flex-col gap-3 p-3'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h2 className='line-clamp-2 text-sm font-semibold text-primary-token'>
          Version History
        </h2>
        <Button size='sm' variant='ghost' onClick={onBack}>
          Back To Document
        </Button>
      </div>
      <ul className='divide-y divide-subtle border-y border-subtle'>
        {page.revisions.map(version => (
          <li
            key={version.revision}
            className='flex flex-wrap items-center justify-between gap-2 py-2'
          >
            <div className='min-w-0 flex-1 break-words'>
              <p className='text-sm font-medium text-primary-token'>
                {version.title}
              </p>
              <p className='text-xs text-secondary-token'>
                R{version.revision} · {authors[version.authorKind]} ·{' '}
                <time dateTime={version.createdAt}>
                  {dateFormat.format(new Date(version.createdAt))}
                </time>
              </p>
            </div>
            {version.revision === currentRevision ? (
              <span className='text-xs text-secondary-token'>Current</span>
            ) : (
              <Button
                size='sm'
                variant='secondary'
                aria-label={`Restore version ${version.revision}`}
                disabled={restoreDisabled}
                onClick={() => void onRestore(version.revision)}
              >
                Restore Version
              </Button>
            )}
          </li>
        ))}
      </ul>
      {loading ? (
        <p role='status' className='text-sm text-secondary-token'>
          Loading versions…
        </p>
      ) : null}
      {failed ? (
        <p role='alert' className='text-sm text-secondary-token'>
          Could not load versions.
        </p>
      ) : null}
      {!loading && (failed || page.nextBefore !== null) ? (
        <Button
          size='sm'
          variant='secondary'
          onClick={() => void load(page.nextBefore)}
        >
          {failed ? 'Retry' : 'Load Older Versions'}
        </Button>
      ) : null}
    </section>
  );
}

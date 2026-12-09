'use client';

import Image from 'next/image';
import { DrawerActionRow } from '@/components/molecules/drawer/DrawerActionRow';
import type { ReviewInboxPilotCase } from '@/lib/ovie/review-inbox/contract';

interface ReviewInboxListViewProps {
  readonly pilotCase: ReviewInboxPilotCase;
  readonly selectedRevision: string;
  readonly onSelect: (revision: string) => void;
}

/**
 * Desktop: keyboard list + split preview. Mobile: single-column stack with
 * tap targets (buttons provided by parent).
 */
export function ReviewInboxListView({
  pilotCase,
  selectedRevision,
  onSelect,
}: ReviewInboxListViewProps) {
  const preview =
    pilotCase.candidates.find(c => c.revision === selectedRevision) ??
    pilotCase.candidates[0];

  return (
    <div
      className='grid gap-4 md:grid-cols-2'
      data-testid='review-inbox-list-view'
    >
      <RevisionList
        candidates={pilotCase.candidates}
        activeRevision={pilotCase.activeRevision}
        selectedRevision={selectedRevision}
        onSelect={onSelect}
      />
      {preview ? (
        <figure className='min-w-0 rounded-lg border border-subtle bg-surface-0 p-3'>
          <figcaption className='mb-2 text-xs text-secondary-token'>
            Preview · {preview.label}
          </figcaption>
          <Image
            src={preview.src}
            alt={preview.label}
            width={preview.width}
            height={preview.height}
            unoptimized
            className='h-auto max-h-80 w-full object-contain'
          />
        </figure>
      ) : null}
    </div>
  );
}

function RevisionList({
  candidates,
  activeRevision,
  selectedRevision,
  onSelect,
}: Readonly<{
  candidates: ReviewInboxPilotCase['candidates'];
  activeRevision: string;
  selectedRevision: string;
  onSelect: (revision: string) => void;
}>) {
  return (
    <div className='min-w-0 space-y-1'>
      <ul className='min-w-0 space-y-1' aria-label='Revision List'>
        {candidates.map(row => {
          const selected = row.revision === selectedRevision;
          return (
            <li key={row.revision}>
              <DrawerActionRow
                label={row.label}
                selected={selected}
                trailing={
                  row.revision === activeRevision ? 'Active' : 'Archive'
                }
                onClick={() => onSelect(row.revision)}
              />
            </li>
          );
        })}
      </ul>
      <p className='text-pretty text-xs text-tertiary-token md:hidden'>
        Tap a row to preview. Swipe actions use the editorial view on small
        screens.
      </p>
    </div>
  );
}

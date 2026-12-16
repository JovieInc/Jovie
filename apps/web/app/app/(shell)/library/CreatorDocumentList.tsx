import { Button } from '@jovie/ui';
import { FileText, Pin } from 'lucide-react';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import { capitalizeFirst } from '@/lib/utils/string-utils';

export function CreatorDocumentList({
  documents,
  loadFailed,
  onSelect,
  selectedId,
}: {
  readonly documents: readonly CreatorDocumentListItem[];
  readonly loadFailed: boolean;
  readonly selectedId?: string | null;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <div className='space-y-0.5 px-2 pb-2'>
      {documents.length === 0 && !loadFailed ? (
        <div className='flex flex-col items-center gap-2 py-12 text-center text-secondary-token'>
          <FileText className='h-5 w-5' aria-hidden='true' />
          <p className='text-sm'>No ideas yet. Save the first one.</p>
        </div>
      ) : (
        [...documents]
          .sort(
            (left, right) =>
              Number(Boolean(right.isVoiceAndBrand)) -
              Number(Boolean(left.isVoiceAndBrand))
          )
          .map(document => (
            <Button
              key={document.id}
              type='button'
              aria-label={
                document.isVoiceAndBrand
                  ? `${document.title}, pinned`
                  : undefined
              }
              aria-pressed={selectedId === document.id}
              data-document-id={document.id}
              variant='ghost'
              onClick={() => onSelect(document.id)}
              size='lg'
              className='flex h-auto min-h-11 w-full min-w-0 justify-start !rounded-md px-2 py-1.5 text-left [&>span]:w-full aria-pressed:bg-surface-2'
            >
              <span className='grid w-full min-w-0 grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-2'>
                {document.isVoiceAndBrand ? (
                  <Pin
                    className='size-4 text-secondary-token'
                    aria-hidden='true'
                  />
                ) : (
                  <FileText
                    className='size-4 text-tertiary-token'
                    aria-hidden='true'
                  />
                )}
                <span className='grid min-w-0'>
                  <span className='truncate text-sm font-medium text-primary-token'>
                    {document.title}
                  </span>
                  <span className='text-xs text-secondary-token'>
                    {document.isVoiceAndBrand
                      ? 'Pinned'
                      : capitalizeFirst(document.kind)}
                  </span>
                </span>
                <span className='text-xs tabular-nums text-secondary-token'>
                  R{document.currentRevision}
                </span>
              </span>
            </Button>
          ))
      )}
    </div>
  );
}

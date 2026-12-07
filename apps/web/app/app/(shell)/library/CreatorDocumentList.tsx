import { Button } from '@jovie/ui';
import { FileText } from 'lucide-react';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import { capitalizeFirst } from '@/lib/utils/string-utils';

export function CreatorDocumentList({
  documents,
  loadFailed,
  onSelect,
}: {
  readonly documents: readonly CreatorDocumentListItem[];
  readonly loadFailed: boolean;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <div className='divide-y divide-subtle border-y border-subtle'>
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
              variant='ghost'
              onClick={() => onSelect(document.id)}
              size='lg'
              className='flex w-full items-center justify-start text-left'
            >
              <span className='min-w-0 truncate text-sm font-medium text-primary-token'>
                {document.title}
              </span>
              <span className='shrink-0 text-xs text-secondary-token'>
                {document.isVoiceAndBrand
                  ? 'Pinned'
                  : capitalizeFirst(document.kind)}{' '}
                · R{document.currentRevision}
              </span>
            </Button>
          ))
      )}
    </div>
  );
}

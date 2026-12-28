import { Button } from '@jovie/ui';
import { FileText, Pin } from 'lucide-react';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import {
  type ContextMenuItemType,
  convertContextMenuItems,
  TableContextMenu,
} from '@/components/organisms/table/molecules/TableContextMenu';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import type { WorkSurface } from '@/lib/library/work-menu';
import { capitalizeFirst } from '@/lib/utils/string-utils';

export function CreatorDocumentList({
  documents,
  getItems,
  loadFailed,
  onSelect,
  selectedId,
}: {
  readonly getItems?: (
    doc: CreatorDocumentListItem,
    surface: WorkSurface
  ) => ContextMenuItemType[];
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
            <TableContextMenu
              key={document.id}
              items={getItems?.(document, 'sidebar')}
            >
              <div className='flex items-center'>
                <Button
                  aria-label={
                    document.isVoiceAndBrand
                      ? `${document.title}, pinned`
                      : undefined
                  }
                  aria-pressed={selectedId === document.id}
                  data-document-id={document.id}
                  variant={selectedId === document.id ? 'secondary' : 'ghost'}
                  size='lg'
                  onClick={() => onSelect(document.id)}
                  className='flex w-full min-w-0 justify-start text-left [&>span]:w-full'
                >
                  <span className='flex w-full min-w-0 items-center gap-2'>
                    {document.isVoiceAndBrand ? (
                      <Pin
                        className='size-4 shrink-0 text-secondary-token'
                        aria-hidden='true'
                      />
                    ) : (
                      <FileText
                        className='size-4 shrink-0 text-tertiary-token'
                        aria-hidden='true'
                      />
                    )}
                    <span className='grid min-w-0 flex-1'>
                      <span className='truncate text-sm font-medium text-primary-token'>
                        {document.title}
                      </span>
                      <span className='text-xs text-secondary-token'>
                        {document.isVoiceAndBrand
                          ? 'Pinned'
                          : capitalizeFirst(document.kind)}
                      </span>
                    </span>
                    <span className='shrink-0 text-xs tabular-nums text-secondary-token'>
                      R{document.currentRevision}
                    </span>
                  </span>
                </Button>
                {getItems ? (
                  <TableActionMenu
                    items={convertContextMenuItems(
                      getItems(document, 'overflow')
                    )}
                  />
                ) : null}
              </div>
            </TableContextMenu>
          ))
      )}
    </div>
  );
}

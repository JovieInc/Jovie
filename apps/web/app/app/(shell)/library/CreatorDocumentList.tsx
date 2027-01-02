import { Button } from '@jovie/ui';
import { FileText, MoreHorizontal, Pin } from 'lucide-react';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import { EmptyState } from '@/components/molecules/EmptyState';
import {
  ShellListRowButton,
  ShellListRowFrame,
} from '@/components/organisms/table/atoms/ShellListRowFrame';
import {
  type ContextMenuItemType,
  convertContextMenuItems,
  TableContextMenu,
} from '@/components/organisms/table/molecules/TableContextMenu';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import type { WorkSurface } from '@/lib/library/work-menu';
import { capitalizeFirst } from '@/lib/utils/string-utils';
import styles from './CreatorDocumentsWorkspace.module.css';

const listDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

export function CreatorDocumentList({
  documents,
  getItems,
  loadFailed,
  onCreate,
  onSelect,
  selectedId,
}: {
  readonly getItems?: (
    doc: CreatorDocumentListItem,
    surface: WorkSurface
  ) => ContextMenuItemType[];
  readonly documents: readonly CreatorDocumentListItem[];
  readonly loadFailed: boolean;
  readonly onCreate?: () => void;
  readonly selectedId?: string | null;
  readonly onSelect: (id: string) => void;
}) {
  if (documents.length === 0) {
    return loadFailed ? null : (
      <EmptyState
        icon={<FileText className='size-5' aria-hidden />}
        heading='Write your first idea'
        description='Keep notes, research and scripts together. New ideas are private.'
        presentation='workspace'
        className='flex-1'
        action={
          onCreate ? { label: 'Save Idea', onClick: onCreate } : undefined
        }
      />
    );
  }

  return (
    <div className='@container/rows pb-2'>
      {[...documents]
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
            <ShellListRowFrame
              chrome='shell'
              isSelected={selectedId === document.id}
              className={`${styles.row} system-b-table-row-height flex items-center gap-2 border-y-0`}
            >
              <ShellListRowButton
                interaction='none'
                isSelected={selectedId === document.id}
                aria-label={
                  document.isVoiceAndBrand
                    ? `${document.title}, pinned`
                    : undefined
                }
                aria-describedby={`document-meta-${document.id}`}
                aria-pressed={selectedId === document.id}
                data-document-id={document.id}
                onClick={() => onSelect(document.id)}
                className='static flex h-full min-w-0 flex-1 items-center gap-2 border-y-0 pl-3 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-focus'
              >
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
                <span className='system-b-table-primary-text truncate font-medium text-primary-token max-sm:pb-4'>
                  {document.title}
                </span>
              </ShellListRowButton>
              <span
                id={`document-meta-${document.id}`}
                className='pointer-events-none flex shrink-0 items-center gap-4 text-app tabular-nums text-tertiary-token'
              >
                <span className='max-sm:absolute max-sm:bottom-1 max-sm:left-9 sm:hidden sm:@lg/rows:block sm:@lg/rows:w-24'>
                  {document.isVoiceAndBrand
                    ? 'Pinned'
                    : capitalizeFirst(document.kind)}
                </span>
                <span className='text-right @lg/rows:w-10'>
                  R{document.currentRevision}
                </span>
                {Number.isFinite(Date.parse(document.updatedAt)) ? (
                  <time
                    dateTime={document.updatedAt}
                    className='hidden w-28 text-right sm:@xl/rows:block'
                  >
                    {listDate.format(new Date(document.updatedAt))}
                  </time>
                ) : null}
              </span>
              {getItems ? (
                <span
                  className={`${styles.menu} system-b-table-contextual-action relative flex h-full w-11 shrink-0 items-center justify-center overflow-clip`}
                >
                  <TableActionMenu
                    trigger='custom'
                    items={convertContextMenuItems(
                      getItems(document, 'overflow')
                    )}
                  >
                    <Button variant='ghost' size='icon-lg'>
                      <MoreHorizontal aria-hidden className='size-4' />
                      <span className='sr-only'>More actions</span>
                    </Button>
                  </TableActionMenu>
                </span>
              ) : null}
            </ShellListRowFrame>
          </TableContextMenu>
        ))}
    </div>
  );
}

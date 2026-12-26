'use client';

import { LoadingSkeleton } from '@/components/molecules/LoadingSkeleton';
import {
  PAGE_TOOLBAR_META_TEXT_CLASS,
  PageToolbar,
  UnifiedTableSkeleton,
} from '@/components/organisms/table';
import { AudienceWorkspaceSwitch } from '@/features/dashboard/molecules/AudienceWorkspaceSwitch';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import { TABLE_MIN_WIDTHS } from '@/lib/constants/layout';
import { cn } from '@/lib/utils';
import { createContactColumns } from './columns';
import { CONTACTS_SKELETON_COLUMN_CONFIG } from './skeleton-config';

// The skeleton only reads headers and widths; no row ever reaches a cell.
const CONTACTS_LOADING_COLUMNS = createContactColumns({ onDelete: () => {} });

const PHONE_COLUMNS = createContactColumns({ onDelete: () => {}, phone: true });

/**
 * The contacts workspace while its chunk loads on a client navigation. It
 * paints the same frame as ContactsTable's own loading state (toolbar, count
 * placeholder, 40px skeleton rows with the real column headers), so nothing
 * moves when the table mounts. A cold load never shows it: the server renders
 * the table, and the client only defers hydrating it.
 */
export function ContactsTableSkeleton() {
  const phone = useBreakpointDown('sm');
  return (
    <div
      className='flex h-full min-h-0 flex-row'
      aria-busy='true'
      data-testid='contacts-table-loading'
    >
      <div className='flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden'>
        <PageToolbar
          start={
            <>
              <AudienceWorkspaceSwitch value='contacts' />
              <span
                className={cn(
                  PAGE_TOOLBAR_META_TEXT_CLASS,
                  'ml-2 shrink-0 max-sm:sr-only'
                )}
              >
                <span className='sr-only'>Loading contacts</span>
                <span
                  aria-hidden='true'
                  className='inline-block h-3 w-16 animate-pulse rounded-sm bg-surface-1 align-middle motion-reduce:animate-none'
                />
              </span>
            </>
          }
          end={
            <LoadingSkeleton
              announce={false}
              height='h-7'
              width='w-28'
              rounded='full'
            />
          }
        />
        <div className='flex min-h-0 flex-1 overflow-auto'>
          <UnifiedTableSkeleton
            columns={phone ? PHONE_COLUMNS : CONTACTS_LOADING_COLUMNS}
            skeletonColumnConfig={CONTACTS_SKELETON_COLUMN_CONFIG}
            rowMode='compact'
            hideHeader={phone}
            minWidth={phone ? '0' : `${TABLE_MIN_WIDTHS.MEDIUM}px`}
            phoneList={phone}
            className='text-app'
          />
        </div>
      </div>
    </div>
  );
}

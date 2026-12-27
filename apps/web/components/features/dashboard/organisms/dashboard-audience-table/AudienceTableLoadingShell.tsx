'use client';

// @coverage-via apps/web/tests/unit/dashboard/audience-workspace-evals.test.tsx
import { LoadingSkeleton } from '@/components/molecules/LoadingSkeleton';
import { PageShell } from '@/components/organisms/PageShell';
import {
  PageToolbar,
  UnifiedTableSkeleton,
} from '@/components/organisms/table';
import { AudienceWorkspaceSwitch } from '@/features/dashboard/molecules/AudienceWorkspaceSwitch';
import { SKELETON_ROW_COUNT } from '@/lib/constants/layout';
import {
  AUDIENCE_TABLE_CONTAINER_CLASS,
  AUDIENCE_TABLE_SKELETON_COLUMN_CONFIG,
  buildAudienceMemberColumns,
} from './table-config';

const AUDIENCE_MOBILE_ROW_KEYS = Array.from(
  { length: SKELETON_ROW_COUNT.MOBILE },
  (_, i) => `audience-mobile-${i + 1}`
);
const AUDIENCE_LOADING_COLUMNS = buildAudienceMemberColumns('members');

export function AudienceTableLoadingShell() {
  return (
    <PageShell
      frame='none'
      contentPadding='none'
      aria-busy='true'
      aria-label='Loading Audience'
      data-testid='dashboard-audience-loading'
      surfaceMode='table'
      toolbar={
        <PageToolbar
          data-testid='audience-table-toolbar'
          className='max-sm:flex-wrap'
          startClassName='max-sm:basis-full'
          endClassName='max-sm:ml-0'
          start={<AudienceWorkspaceSwitch value='audience' />}
          end={
            <>
              <LoadingSkeleton height='h-7' width='w-28' rounded='full' />
              <LoadingSkeleton height='h-7' width='w-7' rounded='full' />
              <LoadingSkeleton height='h-7' width='w-7' rounded='full' />
            </>
          }
        />
      }
    >
      <div className='flex-1 min-h-0 overflow-hidden bg-(--app-shell-content-surface)'>
        <div className='flex h-full min-h-0 flex-col'>
          <div className='flex-1 min-h-0 overflow-hidden md:hidden'>
            <div className='divide-y divide-subtle'>
              {AUDIENCE_MOBILE_ROW_KEYS.map(key => (
                <div
                  key={key}
                  data-testid='audience-mobile-loading-row'
                  className='flex h-(--phone-list-row-height) items-center gap-3 px-4'
                >
                  <LoadingSkeleton
                    height='h-9'
                    width='w-9'
                    rounded='full'
                    className='shrink-0'
                  />
                  <div className='flex-1 min-w-0 space-y-1.5'>
                    <LoadingSkeleton height='h-4' width='w-32' rounded='md' />
                    <LoadingSkeleton height='h-3' width='w-40' rounded='sm' />
                  </div>
                  <LoadingSkeleton
                    height='h-3'
                    width='w-14'
                    rounded='sm'
                    className='shrink-0'
                  />
                </div>
              ))}
            </div>
          </div>

          <div className='max-md:hidden flex-1 min-h-0 overflow-hidden'>
            <UnifiedTableSkeleton
              columns={AUDIENCE_LOADING_COLUMNS}
              skeletonRows={SKELETON_ROW_COUNT.TABLE}
              skeletonColumnConfig={AUDIENCE_TABLE_SKELETON_COLUMN_CONFIG}
              rowMode='compact'
              minWidth='800px'
              className='text-app'
              containerClassName={AUDIENCE_TABLE_CONTAINER_CLASS}
            />
          </div>
        </div>
      </div>
    </PageShell>
  );
}

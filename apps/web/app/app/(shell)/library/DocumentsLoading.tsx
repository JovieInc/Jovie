import { Skeleton } from '@jovie/ui';
import styles from './CreatorDocumentsWorkspace.module.css';

export function DocumentListLoading() {
  return (
    <div role='status' aria-busy='true' className='px-3'>
      <span className='sr-only'>Loading documents…</span>
      {['w-2/5', 'w-1/2', 'w-1/3', 'w-3/5', 'w-1/4'].map(width => (
        <div
          key={width}
          aria-hidden
          className={`${styles.row} system-b-table-row-height flex items-center gap-2`}
        >
          <Skeleton className='size-4' />
          <Skeleton height='h-3' className={width} />
        </div>
      ))}
    </div>
  );
}

export function DocumentsLoading() {
  return (
    <div className='@container/documents flex min-w-0 flex-1'>
      <div className='hidden w-64 @3xl/documents:block @5xl/documents:w-80'>
        <div className='flex h-12 items-center px-3'>
          <Skeleton height='h-4' className='w-20' />
        </div>
        <DocumentListLoading />
      </div>
      <div role='status' aria-busy='true' className='min-w-0 flex-1'>
        <span className='sr-only'>Loading document…</span>
        <div aria-hidden className='mx-auto max-w-prose-canonical px-5 pt-20'>
          <Skeleton height='h-8' className='w-3/5' />
          <Skeleton height='h-4' className='mt-3 w-2/5' />
          <Skeleton height='h-4' className='mt-8 w-full' />
          <Skeleton height='h-4' className='mt-3 w-4/5' />
        </div>
      </div>
    </div>
  );
}

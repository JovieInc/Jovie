import { LoadingSkeleton } from '@/components/molecules/LoadingSkeleton';
import { UpgradeScreen } from './UpgradeScreen';

export interface UpgradeScreenSkeletonProps {
  /** `offer`: plan, price, three lines, button. `confirmation`: title, line, buttons. */
  readonly variant: 'offer' | 'confirmation';
}

/**
 * Loading state for the upgrade screens, drawn in the same frame and at the
 * same heights so the loaded screen lands without moving anything.
 */
export function UpgradeScreenSkeleton({ variant }: UpgradeScreenSkeletonProps) {
  return (
    <UpgradeScreen
      data-testid='upgrade-screen-skeleton'
      preview={
        <div
          className='min-h-96 w-full flex-1 rounded-t-3xl border border-b-0 border-subtle skeleton motion-reduce:animate-none'
          aria-hidden='true'
        />
      }
    >
      <div
        className='flex w-full flex-col items-center'
        role='status'
        aria-label='Loading'
      >
        {variant === 'offer' ? (
          <>
            <LoadingSkeleton height='h-5' width='w-28' rounded='md' />
            <LoadingSkeleton
              height='h-12'
              width='w-32'
              rounded='md'
              className='mt-2'
            />
            <div className='mt-4 flex w-full flex-col items-center gap-2'>
              <LoadingSkeleton height='h-4' width='w-64' rounded='md' />
              <LoadingSkeleton height='h-4' width='w-56' rounded='md' />
              <LoadingSkeleton height='h-4' width='w-64' rounded='md' />
            </div>
          </>
        ) : (
          <>
            <LoadingSkeleton height='h-8' width='w-64' rounded='md' />
            <LoadingSkeleton
              height='h-4'
              width='w-56'
              rounded='md'
              className='mt-3'
            />
          </>
        )}
        <LoadingSkeleton
          height='h-9'
          width='w-40'
          rounded='full'
          className='mt-6'
        />
      </div>
    </UpgradeScreen>
  );
}

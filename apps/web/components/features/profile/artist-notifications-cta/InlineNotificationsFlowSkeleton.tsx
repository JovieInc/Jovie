import { LoadingSkeleton } from '@jovie/ui';

export function InlineNotificationsFlowSkeleton() {
  return (
    <output
      aria-busy='true'
      data-testid='profile-mobile-notifications-flow-skeleton'
      className='mx-auto block w-full max-w-md space-y-4 px-5 py-6'
    >
      <span className='sr-only'>Loading subscription form</span>
      <LoadingSkeleton height='h-6' width='w-3/4' announce={false} />
      <LoadingSkeleton height='h-11' width='w-full' announce={false} />
      <LoadingSkeleton height='h-12' width='w-full' announce={false} />
      <LoadingSkeleton
        height='h-11'
        width='w-full'
        rounded='full'
        announce={false}
      />
      <LoadingSkeleton height='h-14' width='w-full' announce={false} />
    </output>
  );
}

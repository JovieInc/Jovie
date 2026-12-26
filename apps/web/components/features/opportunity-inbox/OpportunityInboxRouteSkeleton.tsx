import { LoadingSkeleton } from '@jovie/ui';
import styles from './HomeCatalogOverview.module.css';
import { HomeDock } from './HomeDock';

const INBOX_LOADING_CARDS = [
  { key: 'inbox-loading-1', titleWidth: 'w-3/4', bodyWidth: 'w-1/2' },
  { key: 'inbox-loading-2', titleWidth: 'w-2/3', bodyWidth: 'w-2/5' },
  { key: 'inbox-loading-3', titleWidth: 'w-4/5', bodyWidth: 'w-1/3' },
] as const;

/** One placeholder bar; the region around it owns the loading announcement. */
function Bar({
  height,
  width = 'w-full',
  rounded = 'sm',
}: {
  readonly height: string;
  readonly width?: string;
  readonly rounded?: 'sm' | 'md' | 'full';
}) {
  return (
    <LoadingSkeleton
      height={height}
      width={width}
      rounded={rounded}
      announce={false}
    />
  );
}

/** Card-shaped placeholders for the Needs You queue. */
export function OpportunityInboxLoadingCards() {
  return (
    <div
      role='status'
      aria-busy='true'
      className='system-b-opportunity-inbox-feed'
      data-testid='opportunity-inbox-loading'
    >
      <span className='sr-only'>Loading Your Inbox</span>
      {INBOX_LOADING_CARDS.map(card => (
        <div
          key={card.key}
          data-testid='opportunity-inbox-loading-card'
          className='flex flex-col gap-2 py-4'
        >
          <Bar height='h-3' width='w-20' rounded='full' />
          <Bar height='h-4' width={card.titleWidth} />
          <Bar height='h-3' width={card.bodyWidth} />
          <div className='mt-2 flex gap-2'>
            <div className='w-20'>
              <Bar height='h-7' rounded='full' />
            </div>
            <div className='w-16'>
              <Bar height='h-7' rounded='full' />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomeCatalogSkeleton() {
  return (
    <div
      className={styles.catalog}
      aria-busy='true'
      data-testid='home-catalog-loading'
    >
      <div className={styles.lead}>
        <Bar height='h-24' rounded='md' />
        <div className='space-y-2'>
          <Bar height='h-7' width='w-4/5' />
          <Bar height='h-5' width='w-3/4' />
          <Bar height='h-8' width='w-32' />
        </div>
      </div>
      {['waiting', 'doing', 'activity'].map(group => (
        <div key={group}>
          <div className='h-6'>
            <Bar height='h-4' width='w-24' />
          </div>
          {['w-3/4', 'w-1/2'].map(width => (
            <div key={width} className={styles.row}>
              <Bar height='h-3' width={width} />
              <Bar height='h-3' width='w-12' />
            </div>
          ))}
        </div>
      ))}
      <HomeDock>
        <Bar height='h-11 sm:h-10' rounded='md' />
      </HomeDock>
    </div>
  );
}

export function OpportunityInboxRouteSkeleton() {
  return (
    <section
      aria-label='Loading Inbox'
      aria-busy='true'
      className='flex min-h-0 w-full flex-1 flex-col overflow-hidden'
      data-testid='opportunity-inbox-route-skeleton'
    >
      <div className='system-b-opportunity-inbox-page'>
        <div
          role='status'
          className='flex flex-1 flex-col'
          data-testid='opportunity-inbox-loading'
        >
          <span className='sr-only'>Loading Your Inbox</span>
          <HomeCatalogSkeleton />
        </div>
      </div>
    </section>
  );
}

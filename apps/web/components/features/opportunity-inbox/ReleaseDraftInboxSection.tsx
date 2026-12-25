import type { ReleaseDraftInboxItem } from '@/lib/approvals/release-draft-item';
import { ReleaseDraftInboxCard } from './ReleaseDraftInboxCard';

export interface ReleaseDraftInboxSectionProps {
  readonly items: readonly ReleaseDraftInboxItem[];
}

export function ReleaseDraftInboxSection({
  items,
}: ReleaseDraftInboxSectionProps) {
  if (items.length === 0) return null;
  return (
    <section
      className='system-b-opportunity-inbox-feed mb-5'
      aria-labelledby='release-drafts-label'
      data-testid='release-draft-inbox'
    >
      <h2
        id='release-drafts-label'
        className='system-b-opportunity-inbox-section-label text-balance'
      >
        Release Drafts
      </h2>
      <div className='system-b-opportunity-inbox-feed-list'>
        {items.map(item => (
          <ReleaseDraftInboxCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}

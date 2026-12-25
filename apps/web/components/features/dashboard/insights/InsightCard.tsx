'use client';

import type { InsightResponse } from '@/types/insights';
import { InsightActions } from './InsightActions';
import { InsightCategoryIcon } from './InsightCategoryIcon';

const PRIORITY_LABELS = {
  high: 'High priority',
  medium: 'Medium',
  low: 'Low',
} as const;

interface InsightCardProps {
  readonly insight: InsightResponse;
}

export function InsightCard({ insight }: InsightCardProps) {
  return (
    <article
      className='border-b border-subtle px-1 py-3.5 transition-colors duration-subtle last:border-b-0 hover:bg-surface-0/60'
      aria-label={`${PRIORITY_LABELS[insight.priority]} insight: ${insight.title}`}
    >
      <div className='flex items-start gap-3'>
        <InsightCategoryIcon category={insight.category} />

        <div className='min-w-0 flex-1'>
          <h3 className='text-balance text-app font-semibold leading-snug text-primary-token'>
            {insight.title}
          </h3>

          <p className='mt-1 text-app leading-relaxed text-secondary-token'>
            {insight.description}
          </p>

          {insight.actionSuggestion ? (
            <p className='mt-2 text-xs font-caption leading-5 text-primary-token'>
              {insight.actionSuggestion}
            </p>
          ) : null}

          <div className='mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-subtle pt-3'>
            <span className='text-3xs font-caption text-tertiary-token capitalize'>
              {insight.category}
            </span>
            <InsightActions insightId={insight.id} />
          </div>
        </div>
      </div>
    </article>
  );
}

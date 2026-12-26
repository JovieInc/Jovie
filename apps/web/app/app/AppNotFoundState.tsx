'use client';

import { EmptyState } from '@/components/molecules/EmptyState';
import { APP_ROUTES } from '@/constants/routes';
import type { NotFoundCopy } from '@/lib/routing/not-found-copy';

/**
 * The app's one "not found" state, inside the shell and out: what happened,
 * what it means, one button. Callers pass the shared 404 words.
 */
export function AppNotFoundState({
  title,
  description,
}: Readonly<NotFoundCopy>) {
  return (
    <div
      className='flex min-h-0 flex-1 items-center justify-center p-6'
      data-testid='not-found'
    >
      <EmptyState
        heading={title}
        headingLevel={2}
        description={description}
        action={{ label: 'Go Home', href: APP_ROUTES.DASHBOARD }}
      />
    </div>
  );
}

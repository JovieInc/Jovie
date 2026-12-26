import { EmptyState } from '@/components/molecules/EmptyState';
import { APP_ROUTES } from '@/constants/routes';
import { getNotFoundCopy } from '@/lib/routing/not-found-copy';

/**
 * The app's one "not found" state. The shell renders it inside its own frame
 * (`(shell)/not-found.tsx`), so a wrong address keeps the sidebar.
 */
export function AppNotFoundState() {
  const copy = getNotFoundCopy('generic');

  return (
    <div
      className='flex min-h-0 flex-1 items-center justify-center p-6'
      data-testid='not-found'
    >
      <EmptyState
        heading={copy.title}
        headingLevel={2}
        description={copy.description}
        action={{ label: 'Go Home', href: APP_ROUTES.DASHBOARD }}
      />
    </div>
  );
}

/**
 * App 404 for routes outside the shell (for example Money). Nothing around it
 * owns the height, so it fills the viewport to stay centered.
 */
export default function AppNotFound() {
  return (
    <main className='flex min-h-dvh'>
      <AppNotFoundState />
    </main>
  );
}

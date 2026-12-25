'use client';

import { Button } from '@jovie/ui';
import { type ComponentProps, lazy, Suspense } from 'react';
import { EntitySidebarShell } from '@/components/molecules/drawer';
import { SIDEBAR_WIDTH } from '@/lib/constants/layout';
import type { ReleasePanelStatus } from './task-presentation';

// Opened on demand; see the source contract test for why these stay lazy.
const ReleaseSidebar = lazy(() =>
  import('@/components/organisms/release-sidebar').then(m => ({
    default: m.ReleaseSidebar,
  }))
);

/** What the task shows in place of its release until the release is ready. */
export function TaskReleasePanelStatus({
  status,
  onClose,
  onRetry,
}: Readonly<{
  status: ReleasePanelStatus;
  onClose: () => void;
  onRetry?: () => void;
}>) {
  const copy = {
    loading: {
      title: 'Loading release',
      body: 'Getting release context for this task.',
    },
    error: {
      title: "Couldn't load this release",
      body: 'We hit a problem loading this release. Try again when the connection settles.',
    },
    empty: {
      title: 'Release not found',
      body: 'This task links to a release that is no longer in this profile.',
    },
  } satisfies Record<ReleasePanelStatus, { title: string; body: string }>;

  const state = copy[status];

  return (
    <EntitySidebarShell
      isOpen
      width={SIDEBAR_WIDTH}
      ariaLabel='Release Details'
      title='Release'
      onClose={onClose}
      scrollStrategy='shell'
      workspaceSurface='raised'
      data-testid='task-release-panel-status'
    >
      <div
        className='rounded-lg border border-subtle bg-surface-1 px-3 py-3'
        data-testid={`task-release-panel-${status}`}
      >
        {status === 'loading' ? (
          <div className='mb-3 h-20 rounded-md skeleton' aria-hidden='true' />
        ) : null}
        <p className='text-sm font-medium text-primary-token'>{state.title}</p>
        <p className='mt-1 text-xs leading-5 text-secondary-token'>
          {state.body}
        </p>
        {status === 'error' && onRetry ? (
          <Button
            type='button'
            size='sm'
            variant='secondary'
            className='mt-3'
            onClick={onRetry}
          >
            Retry
          </Button>
        ) : null}
      </div>
    </EntitySidebarShell>
  );
}

/** The release a task links to, loaded the first time one is opened. */
export function TaskReleasePanel(
  props: Readonly<ComponentProps<typeof ReleaseSidebar>> & {
    readonly onClose: () => void;
  }
) {
  return (
    <Suspense
      fallback={
        <TaskReleasePanelStatus status='loading' onClose={props.onClose} />
      }
    >
      <ReleaseSidebar {...props} />
    </Suspense>
  );
}

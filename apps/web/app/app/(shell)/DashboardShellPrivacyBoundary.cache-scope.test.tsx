/**
 * JOV-17681: the streamed loading shell mounts beside the real one while the
 * page hydrates. Its stand-in data has no profile, and publishing that as the
 * cache scope looked like a profile switch: every hard load threw away the
 * prefetched queries and mounted the whole app a second time.
 */
import { useQueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QueryProvider,
  resetBrowserQueryClientForTests,
} from '@/components/providers/QueryProvider';
import {
  getCacheGeneration,
  getCacheScope,
  resetCacheIsolationForTests,
} from '@/lib/queries/cache-isolation';
import { DashboardShellPrivacyBoundary } from './DashboardShellPrivacyBoundary';
import type { DashboardData } from './dashboard/actions/dashboard-data';

vi.mock('@/hooks/useJovieAuth', () => ({
  useAuthSafe: () => ({
    isLoaded: true,
    isSignedIn: true,
    userId: 'user-1',
    sessionId: 'session-1',
  }),
}));
vi.mock('@/components/organisms/AuthShellWrapper', () => ({
  AuthShellWrapper: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/lib/app-shell/WorkspaceLockScreenLazy', () => ({
  WorkspaceLockScreenLazy: () => <div>Unlock Ovie</div>,
}));

const PREFETCHED_KEY = ['tasks', 'list', 'profile-1'];
let mounts = 0;

function PageProbe() {
  const queryClient = useQueryClient();
  useState(() => {
    mounts += 1;
    if (mounts === 1) queryClient.setQueryData(PREFETCHED_KEY, ['task']);
    return null;
  });
  return (
    <div data-testid='page'>
      {String(queryClient.getQueryData(PREFETCHED_KEY))}
    </div>
  );
}

function shell(
  profileId: string | null,
  options: { framePlaceholder?: boolean; initiallyLocked?: boolean } = {}
) {
  return (
    <DashboardShellPrivacyBoundary
      mode={options.initiallyLocked ? 'ov' : 'customer'}
      userId='user-1'
      dashboardData={
        {
          user: { id: 'user-1' },
          creatorProfiles: [],
          selectedProfile: profileId ? { id: profileId } : null,
        } as unknown as DashboardData
      }
      initiallyLocked={options.initiallyLocked ?? false}
      privacyEnabled={options.initiallyLocked ?? false}
      lockedUntil={null}
      sidebarDefaultOpen
      previewPanelDefaultOpen={false}
      persistSidebarCollapsed={async () => {}}
      framePlaceholder={options.framePlaceholder}
    >
      {null}
    </DashboardShellPrivacyBoundary>
  );
}

/**
 * Swaps the real shell for another one, as hydration does while the streamed
 * fallback is showing. Only one is mounted at a time so a regression fails
 * here instead of remounting both forever.
 */
function swapShell(next: React.ReactNode) {
  const tree = (key: string, current: React.ReactNode) => (
    <QueryProvider>
      <PageProbe />
      <div key={key}>{current}</div>
    </QueryProvider>
  );
  const view = render(tree('real', shell('profile-1')));
  view.rerender(tree('next', next));
}

describe('shell cache scope', () => {
  beforeEach(() => {
    mounts = 0;
    resetCacheIsolationForTests();
    resetBrowserQueryClientForTests();
  });
  afterEach(() => {
    resetCacheIsolationForTests();
    resetBrowserQueryClientForTests();
  });

  it('keeps the page and its prefetched data when the loading shell mounts', () => {
    swapShell(shell(null, { framePlaceholder: true }));

    expect(getCacheGeneration()).toBe(0);
    expect(getCacheScope().profileId).toBe('profile-1');
    expect(mounts).toBe(1);
    expect(screen.getByTestId('page')).toHaveTextContent('task');
  });

  it('still fences when a locked workspace drops the profile', () => {
    swapShell(shell(null, { framePlaceholder: true, initiallyLocked: true }));

    expect(getCacheGeneration()).toBeGreaterThan(0);
  });
});

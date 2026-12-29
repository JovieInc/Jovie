import { useQueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@/lib/queries/keys';
import { useTaskStatsQuery } from '@/lib/queries/useTasksQuery';

const { getTaskStats } = vi.hoisted(() => ({ getTaskStats: vi.fn() }));
vi.mock('@/app/app/(shell)/dashboard/tasks/task-actions', () => ({
  getTaskStats,
}));

vi.mock('@jovie/ui', () => ({
  TooltipProvider: ({
    children,
    delayDuration,
    skipDelayDuration,
  }: {
    readonly children: ReactNode;
    delayDuration?: number;
    skipDelayDuration?: number;
  }) => (
    <div
      data-testid='demo-tooltip-scope'
      data-delay={delayDuration}
      data-skip={skipDelayDuration}
    >
      {children}
    </div>
  ),
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  DashboardDataProvider: ({ children }: { readonly children: ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@/components/organisms/AuthShellWrapper', () => ({
  AuthShellWrapper: ({ children }: { readonly children: ReactNode }) => (
    <div data-testid='demo-auth-shell-wrapper'>{children}</div>
  ),
}));

vi.mock('@/components/providers/NuqsProvider', () => ({
  NuqsProvider: ({ children }: { readonly children: ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  ClerkSafeDefaultsProvider: ({
    children,
    fixtureUser,
  }: {
    readonly children: ReactNode;
    readonly fixtureUser?: { fullName: string | null } | null;
  }) => (
    <div data-testid='demo-identity' data-name={fixtureUser?.fullName}>
      {children}
    </div>
  ),
}));

let params = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useSearchParams: () => params,
}));

vi.mock('./DemoPlayerCapture', () => ({
  DemoPlayerCapture: () => <span data-testid='capture-player' />,
}));

import { DemoAuthShell } from './DemoAuthShell';
import { DemoClientProviders } from './DemoClientProviders';
import {
  DEMO_DASHBOARD_DATA,
  FOUNDER_DEMO_DASHBOARD_DATA,
} from './mock-dashboard-data';

function DemoTaskCount({ profileId }: { readonly profileId?: string }) {
  const { data } = useTaskStatsQuery(profileId);
  return (
    <output data-waiting={data?.waitingTaskCount}>
      {data?.activeTodoCount ?? 'missing'}
    </output>
  );
}

function DemoQueryProbe() {
  const queryClient = useQueryClient();
  const billing = queryClient.getQueryData<{ plan: string }>(
    queryKeys.billing.status()
  );
  const usage = queryClient.getQueryData<{
    remaining: number;
    weeklyLimit: number;
  }>(queryKeys.chat.usage());

  return (
    <div>
      <span data-testid='demo-billing-plan'>{billing?.plan}</span>
      <span data-testid='demo-usage-snapshot'>
        {usage?.remaining}/{usage?.weeklyLimit}
      </span>
    </div>
  );
}

describe('DemoAuthShell', () => {
  afterEach(() => {
    params = new URLSearchParams();
  });

  it.each([
    [false, DEMO_DASHBOARD_DATA],
    [true, FOUNDER_DEMO_DASHBOARD_DATA],
  ] as const)(
    'keeps the sidebar count local (capturePlayer=%s)',
    (capture, data) => {
      render(
        <DemoAuthShell capturePlayer={capture}>
          <DemoTaskCount profileId={data.selectedProfile?.id} />
        </DemoAuthShell>
      );
      expect(screen.getByRole('status')).toHaveTextContent('0');
      expect(screen.getByRole('status')).toHaveAttribute('data-waiting', '0');
      expect(getTaskStats).not.toHaveBeenCalled();
    }
  );

  it('only mounts the capture player for the exact opt-in URL value', () => {
    params.set('capturePlayer', 'true');
    const view = render(
      <DemoAuthShell>
        <DemoQueryProbe />
      </DemoAuthShell>
    );
    expect(screen.queryByTestId('capture-player')).toBeNull();
    expect(screen.getByTestId('demo-identity')).toHaveAttribute(
      'data-name',
      'Ivo Lindqvist'
    );
    params.set('capturePlayer', '1');
    view.rerender(
      <DemoAuthShell>
        <DemoQueryProbe />
      </DemoAuthShell>
    );
    expect(screen.getByTestId('capture-player')).toBeInTheDocument();
    expect(screen.getByTestId('demo-identity')).toHaveAttribute(
      'data-name',
      'Tim White'
    );
  });

  it('forces the capture player via the prop when no URL opt-in exists', () => {
    render(
      <DemoAuthShell capturePlayer>
        <DemoQueryProbe />
      </DemoAuthShell>
    );
    expect(screen.getByTestId('capture-player')).toBeInTheDocument();
    expect(screen.getByTestId('demo-identity')).toHaveAttribute(
      'data-name',
      'Tim White'
    );
  });
  it('keeps the standalone demo on the shared tooltip timing scope', () => {
    render(
      <DemoClientProviders>
        <button type='button'>Demo action</button>
      </DemoClientProviders>
    );
    expect(screen.getByRole('button', { name: 'Demo action' })).toBeVisible();
    expect(screen.getByTestId('demo-tooltip-scope')).not.toHaveAttribute(
      'data-delay'
    );
    expect(screen.getByTestId('demo-tooltip-scope')).not.toHaveAttribute(
      'data-skip'
    );
  });
  it('renders children with seeded demo billing and weekly usage data', () => {
    render(
      <DemoAuthShell>
        <DemoQueryProbe />
      </DemoAuthShell>
    );

    expect(screen.getByTestId('demo-tooltip-scope')).not.toHaveAttribute(
      'data-delay'
    );
    expect(screen.getByTestId('demo-tooltip-scope')).not.toHaveAttribute(
      'data-skip'
    );
    expect(screen.getByTestId('demo-auth-shell-wrapper')).toBeInTheDocument();
    expect(screen.getByTestId('demo-billing-plan')).toHaveTextContent('max');
    expect(screen.getByTestId('demo-usage-snapshot')).toHaveTextContent(
      '122/250'
    );
  });
});

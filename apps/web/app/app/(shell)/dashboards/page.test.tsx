import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  captureError: vi.fn(),
  listDashboardsForOwner: vi.fn(),
  loadAppShellRouteContext: vi.fn(),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mocks.captureError,
}));
vi.mock('@/lib/views/service.server', () => ({
  listDashboardsForOwner: mocks.listDashboardsForOwner,
}));
vi.mock('../app-shell-route-context', () => ({
  loadAppShellRouteContext: mocks.loadAppShellRouteContext,
}));
vi.mock('@/components/organisms/WorkspacePage', () => ({
  WorkspacePage: ({
    toolbar,
    children,
    ...props
  }: {
    toolbar: ReactElement;
    children: ReactElement;
    surfaceMode?: string;
    'data-testid'?: string;
  }) => (
    <div
      data-testid={props['data-testid']}
      data-surface-mode={props.surfaceMode}
    >
      {toolbar}
      {children}
    </div>
  ),
}));

import DashboardsPage from './page';

describe('DashboardsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadAppShellRouteContext.mockResolvedValue({
      ok: true,
      userId: 'user_1',
    });
  });

  it('renders on the shared workspace table layout with no page heading', async () => {
    mocks.listDashboardsForOwner.mockResolvedValue([
      {
        id: '1',
        title: 'Weekly snapshot',
        token: 'a'.repeat(32),
        version: 1,
        source: 'agent',
        updatedAt: new Date('2026-11-22T00:00:00.000Z'),
      },
    ]);
    render(await DashboardsPage());

    const page = screen.getByTestId('dashboards-page');
    expect(page).toHaveAttribute('data-surface-mode', 'table');
    expect(screen.getByText('1 dashboard')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(page.className).not.toMatch(/max-w-/);
  });

  it('keeps the page up and says so when the list cannot load', async () => {
    mocks.listDashboardsForOwner.mockRejectedValue(new Error('db down'));
    render(await DashboardsPage());

    expect(
      screen.getByText('0 dashboards · could not load your dashboards')
    ).toBeInTheDocument();
    expect(mocks.captureError).toHaveBeenCalledWith(
      'Dashboards list load failed',
      expect.any(Error),
      { route: '/app/dashboards' }
    );
  });

  it('returns the shell error when the route context fails', async () => {
    mocks.loadAppShellRouteContext.mockResolvedValue({
      ok: false,
      error: <p>shell error</p>,
    });
    render(await DashboardsPage());
    expect(screen.getByText('shell error')).toBeInTheDocument();
    expect(mocks.listDashboardsForOwner).not.toHaveBeenCalled();
  });
});

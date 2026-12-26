import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectedTasksNavCount } from './ConnectedTasksNavCount';

const { mockUsePlanGate, mockUseTaskStatsQuery } = vi.hoisted(() => ({
  mockUsePlanGate: vi.fn(),
  mockUseTaskStatsQuery: vi.fn(),
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({ selectedProfile: { id: 'profile_1' } }),
}));

vi.mock('@/lib/queries', () => ({
  usePlanGate: mockUsePlanGate,
}));

vi.mock('@/lib/queries/useTasksQuery', () => ({
  useTaskStatsQuery: mockUseTaskStatsQuery,
}));

describe('ConnectedTasksNavCount', () => {
  beforeEach(() => {
    mockUseTaskStatsQuery.mockReset();
    mockUseTaskStatsQuery.mockReturnValue({
      data: { activeTodoCount: 3, waitingTaskCount: 1 },
    });
  });

  it('does not call the task stats action for plans without Tasks access', () => {
    mockUsePlanGate.mockReturnValue({
      canAccessTasksWorkspace: false,
      isLoading: false,
    });

    render(<ConnectedTasksNavCount />);

    expect(mockUseTaskStatsQuery).toHaveBeenCalledWith('profile_1', {
      enabled: false,
    });
  });

  it('waits for billing before querying', () => {
    mockUsePlanGate.mockReturnValue({
      canAccessTasksWorkspace: true,
      isLoading: true,
    });

    render(<ConnectedTasksNavCount />);

    expect(mockUseTaskStatsQuery).toHaveBeenCalledWith('profile_1', {
      enabled: false,
    });
  });

  it('queries and shows the open-task count when Tasks is available', () => {
    mockUsePlanGate.mockReturnValue({
      canAccessTasksWorkspace: true,
      isLoading: false,
    });

    render(<ConnectedTasksNavCount />);

    expect(mockUseTaskStatsQuery).toHaveBeenCalledWith('profile_1', {
      enabled: true,
    });
    expect(screen.getByTestId('tasks-nav-count').textContent).toContain('3');
  });
});

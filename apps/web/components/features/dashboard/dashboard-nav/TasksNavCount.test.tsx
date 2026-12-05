import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ data: undefined as unknown }));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({ selectedProfile: { id: 'p1' } }),
}));
vi.mock('@/lib/queries/useTasksQuery', () => ({
  useTaskStatsQuery: () => ({ data: state.data }),
}));

import { TasksNavCount } from './TasksNavCount';

describe('TasksNavCount', () => {
  beforeEach(() => {
    state.data = undefined;
  });

  it('shows the real open-task count', () => {
    state.data = { activeTodoCount: 4 };
    render(<TasksNavCount />);
    expect(screen.getByTestId('tasks-nav-count')).toHaveTextContent('4');
  });

  it('renders nothing while loading or at zero', () => {
    const { container, rerender } = render(<TasksNavCount />);
    expect(container).toBeEmptyDOMElement();
    state.data = { activeTodoCount: 0 };
    rerender(<TasksNavCount />);
    expect(container).toBeEmptyDOMElement();
  });
});

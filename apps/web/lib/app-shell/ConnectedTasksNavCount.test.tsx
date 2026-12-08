import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTaskStatsQuery } from '@/lib/queries/useTasksQuery';
import { ConnectedTasksNavCount } from './ConnectedTasksNavCount';

const mocks = vi.hoisted(() => ({
  stats: vi.fn(),
  gate: { canAccessTasksWorkspace: false, isLoading: false, isError: false },
  profileId: 'profile-1' as string | undefined,
}));
vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({ selectedProfile: { id: mocks.profileId } }),
}));
vi.mock('@/lib/queries/usePlanGate', () => ({ usePlanGate: () => mocks.gate }));
vi.mock('@/app/app/(shell)/dashboard/tasks/task-actions', () => ({
  getTaskStats: mocks.stats,
}));

let client: QueryClient;
function Wrapper({ children }: { readonly children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  mocks.gate = {
    canAccessTasksWorkspace: false,
    isLoading: false,
    isError: false,
  };
  mocks.profileId = 'profile-1';
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  mocks.stats.mockResolvedValue({ activeTodoCount: 6, newActiveTodoCount: 0 });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
});

it.each(['free', 'loading', 'billing-error'] as const)(
  'makes zero stats calls and hides the badge for %s entitlement',
  async state => {
    mocks.gate = {
      canAccessTasksWorkspace: state !== 'free',
      isLoading: state === 'loading',
      isError: state === 'billing-error',
    };
    const { container } = render(<ConnectedTasksNavCount />, {
      wrapper: Wrapper,
    });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(mocks.stats).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  }
);

it('shows the paid count and hides cached paid data after entitlement is revoked', async () => {
  mocks.gate.canAccessTasksWorkspace = true;
  const { rerender, container } = render(<ConnectedTasksNavCount />, {
    wrapper: Wrapper,
  });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByText('6')).toBeInTheDocument();
  expect(mocks.stats).toHaveBeenCalledOnce();
  mocks.gate.canAccessTasksWorkspace = false;
  rerender(<ConnectedTasksNavCount />);
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(container).toBeEmptyDOMElement();
  expect(mocks.stats).toHaveBeenCalledOnce();
});

it('does not query without a selected profile', async () => {
  mocks.profileId = undefined;
  mocks.gate.canAccessTasksWorkspace = true;
  render(<ConnectedTasksNavCount />, { wrapper: Wrapper });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(mocks.stats).not.toHaveBeenCalled();
});

it('classifies a serialized denial as quiet data with zero retries', async () => {
  mocks.stats.mockResolvedValue(
    JSON.parse('{"status":"locked","code":"TASKS_WORKSPACE_LOCKED"}')
  );
  const { result } = renderHook(() => useTaskStatsQuery('profile-1'), {
    wrapper: Wrapper,
  });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(result.current.isSuccess).toBe(true);
  expect(result.current.data).toBeNull();
  expect(result.current.failureCount).toBe(0);
  expect(mocks.stats).toHaveBeenCalledOnce();
});

it('deliberate-red fixture: an opaque production throw is an error and retries', async () => {
  mocks.stats.mockRejectedValue(
    Object.assign(
      new Error('An error occurred in the Server Components render.'),
      { digest: 'old-throw-path' }
    )
  );
  const { result } = renderHook(() => useTaskStatsQuery('profile-1'), {
    wrapper: Wrapper,
  });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(result.current.isError).toBe(true);
  expect(result.current.data).toBeUndefined();
  expect(mocks.stats).toHaveBeenCalledTimes(4);
});

it('does not retry a client-side typed denial rejection', async () => {
  mocks.stats.mockRejectedValue({
    status: 'locked',
    code: 'TASKS_WORKSPACE_LOCKED',
  });
  const { result } = renderHook(() => useTaskStatsQuery('profile-1'), {
    wrapper: Wrapper,
  });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(result.current.isError).toBe(true);
  expect(mocks.stats).toHaveBeenCalledOnce();
});

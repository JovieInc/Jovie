import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTourDateReviewMutations } from './useTourDateReviewMutations';

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  reject: vi.fn(),
  undo: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@/app/app/(shell)/dashboard/tour-dates/events-actions', () => ({
  confirmEvent: mocks.confirm,
  rejectEvent: mocks.reject,
  undoRejectEvent: mocks.undo,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock('@/components/feedback', () => ({
  toast: { success: mocks.success, error: mocks.error },
  TOAST_DURATIONS: { ACTION: 8000 },
}));
function setup() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return renderHook(() => useTourDateReviewMutations(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.reject.mockResolvedValue({ ok: true });
  mocks.undo.mockResolvedValue({ ok: true });
});
describe('tour date rejection recovery', () => {
  it('offers Undo only after rejection succeeds and restores the same event once', async () => {
    const { result } = setup();
    await act(() => result.current.rejectMutation.mutateAsync('event-one'));
    const action = mocks.success.mock.calls[0]?.[1]?.action;
    expect(action?.label).toBe('Undo');
    let finish!: (value: { ok: true }) => void;
    mocks.undo.mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    act(() => {
      action.onClick({ detail: 0 });
      action.onClick({ detail: 0 });
    });
    await waitFor(() => expect(mocks.undo).toHaveBeenCalledTimes(1));
    expect(mocks.undo).toHaveBeenCalledWith('event-one');
    await act(async () => finish({ ok: true }));
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith(
        'Tour date restored to review.'
      )
    );
    act(() => action.onClick({ detail: 0 }));
    expect(mocks.undo).toHaveBeenCalledTimes(1);
  });
  it('keeps failed restoration recoverable without claiming success', async () => {
    const { result } = setup();
    await act(() => result.current.rejectMutation.mutateAsync('event-two'));
    const action = mocks.success.mock.calls[0]?.[1]?.action;
    expect(action).toBeDefined();
    mocks.undo.mockResolvedValueOnce({ ok: false, reason: 'not_found' });
    act(() => action.onClick({ detail: 0 }));
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith('Unable to restore tour date')
    );
    expect(mocks.success).not.toHaveBeenCalledWith(
      'Tour date restored to review.'
    );
  });
  it('never offers an undo when rejection failed', async () => {
    mocks.reject.mockResolvedValue({ ok: false, reason: 'unauthorized' });
    const { result } = setup();
    await act(async () => {
      await expect(
        result.current.rejectMutation.mutateAsync('event-three')
      ).rejects.toThrow();
    });
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.undo).not.toHaveBeenCalled();
  });
});

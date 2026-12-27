import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useMutation: vi.fn(),
  useQuery: useQueryMock,
  useQueryClient: vi.fn(),
}));

import {
  billingStatusQueryOptions,
  useBillingStatusQuery,
  useBuildInfoQuery,
  useEarningsQuery,
  useImpersonationQuery,
  useInsightsSummaryQuery,
  useNotificationStatusQuery,
} from '@/lib/queries';

describe('query refetch policies', () => {
  beforeEach(() => {
    useQueryMock.mockReset();
    useQueryMock.mockReturnValue({});
  });

  it('disables focus refetch for impersonation status', () => {
    // useImpersonationQuery syncs the JOV-6186 cache fence via useEffect, so
    // the hook must run inside a React render (hook dispatcher present).
    renderHook(() => useImpersonationQuery());

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        refetchOnWindowFocus: false,
      })
    );
  });

  it('rechecks billing on focus only while a card has failed', () => {
    expect(billingStatusQueryOptions.refetchOnWindowFocus).toBe(false);

    // The hook rechecks a failed card in an effect, so it needs a render.
    renderHook(() => useBillingStatusQuery());

    const { refetchOnWindowFocus } = useQueryMock.mock.calls[0][0];
    const onFocus = (data?: { cardFailed: boolean }) =>
      refetchOnWindowFocus({ state: { data } });
    expect(onFocus()).toBe(false);
    expect(onFocus({ cardFailed: false })).toBe(false);
    expect(onFocus({ cardFailed: true })).toBe('always');
  });

  it('disables mount and focus refetches for notification status', () => {
    useNotificationStatusQuery({
      artistId: 'artist_123',
      email: 'user@example.com',
    });

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        refetchOnMount: false,
        refetchOnWindowFocus: false,
      })
    );
  });

  it('disables focus refetch for build info polling', () => {
    useBuildInfoQuery();

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        refetchOnWindowFocus: false,
      })
    );
  });

  it('disables mount and focus refetch for earnings', () => {
    useEarningsQuery();

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        refetchOnMount: false,
        refetchOnWindowFocus: false,
      })
    );
  });

  it('disables mount refetch for insights summary', () => {
    useInsightsSummaryQuery();

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        refetchOnMount: false,
      })
    );
  });
});

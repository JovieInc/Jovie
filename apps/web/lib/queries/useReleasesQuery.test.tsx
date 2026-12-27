import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { loadReleaseMatrixForProfile } from '@/lib/releases/release-matrix-loader';
import { useReleasesQuery } from './useReleasesQuery';

vi.mock('@/lib/releases/release-matrix-loader', () => ({
  loadReleaseMatrixForProfile: vi.fn(),
}));

it('bounds a stalled palette request and permits a successful retry', async () => {
  const client = new QueryClient();
  vi.mocked(loadReleaseMatrixForProfile)
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce([]);
  const { result } = renderHook(
    () => useReleasesQuery('profile', { timeoutMs: 20 }),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    }
  );
  await waitFor(() =>
    expect(result.current.error?.message).toMatch(/timed out/)
  );
  expect(loadReleaseMatrixForProfile).toHaveBeenCalledOnce();
  await act(async () => {
    await result.current.refetch();
  });
  await waitFor(() => expect(result.current.data).toEqual([]));
});

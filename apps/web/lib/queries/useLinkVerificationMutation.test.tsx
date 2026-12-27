import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLinkVerificationMutation } from './useLinkVerificationMutation';

function wrapper({ children }: { readonly children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
}

describe('useLinkVerificationMutation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('explains an empty answer in plain words', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    );
    const onError = vi.fn();
    const { result } = renderHook(
      () => useLinkVerificationMutation({ onError }),
      { wrapper }
    );

    act(() =>
      result.current.mutate({
        shortId: 'abc123',
        challengeToken: 'token',
        timestamp: 0,
      })
    );

    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0][0].message).toBe(
      "This link didn't open. Please try again."
    );
  });
});

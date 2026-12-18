import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PIPELINE_BOTTLENECK_API } from '@/lib/ovie/pipeline-bottleneck';
import { fetchWithTimeout } from './fetch';
import { usePipelineBottleneckQuery } from './usePipelineBottleneckQuery';

vi.mock('./fetch', () => ({ fetchWithTimeout: vi.fn() }));

const fetchBottleneck = vi.mocked(fetchWithTimeout);
const MINUTE = 60_000;

function mountBottleneck(isAdmin: boolean, client = new QueryClient()) {
  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  return renderHook(() => usePipelineBottleneckQuery(isAdmin), { wrapper });
}

async function advance(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

describe('Ovie pipeline bottleneck refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
    focusManager.setFocused(true);
    fetchBottleneck.mockReset().mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
    focusManager.setFocused(undefined);
    vi.useRealTimers();
  });

  it('uses 31 requests including the initial load during a visible hour', async () => {
    mountBottleneck(true);
    await advance(60 * MINUTE);

    expect(fetchBottleneck).toHaveBeenCalledTimes(31);
    expect(fetchBottleneck).toHaveBeenCalledWith(
      PIPELINE_BOTTLENECK_API,
      expect.objectContaining({ cache: 'no-store' })
    );
  });

  it('reuses fresh data and resumes one read when the window returns stale', async () => {
    const client = new QueryClient();
    const first = mountBottleneck(true, client);
    await advance(MINUTE);
    first.unmount();
    mountBottleneck(true, client);
    expect(fetchBottleneck).toHaveBeenCalledTimes(1);

    focusManager.setFocused(false);
    await advance(8 * MINUTE);
    expect(fetchBottleneck).toHaveBeenCalledTimes(1);

    act(() => focusManager.setFocused(true));
    await advance(0);
    expect(fetchBottleneck).toHaveBeenCalledTimes(2);
  });

  it('never polls for a non-admin', async () => {
    mountBottleneck(false);
    await advance(2 * MINUTE);
    expect(fetchBottleneck).not.toHaveBeenCalled();
  });
});

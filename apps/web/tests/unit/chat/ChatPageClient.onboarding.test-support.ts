import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

interface OnboardingTestContext {
  readonly renderChatPage: (
    conversationId?: string,
    isFirstSession?: boolean
  ) => { unmount: () => void };
  readonly mockInvalidateQueries: unknown;
  readonly mockErrorNotification: unknown;
  readonly setSearchParams: (params: URLSearchParams) => void;
}

/** Register inside the parent suite to retain its existing mocks and reset hook. */
export function registerOnboardingTests({
  renderChatPage,
  mockInvalidateQueries,
  mockErrorNotification,
  setSearchParams,
}: OnboardingTestContext): void {
  it('retries a degraded source refresh on focus without abandoning the mounted handoff', async () => {
    vi.useFakeTimers();
    setSearchParams(new URLSearchParams('from=onboarding'));
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ done: true, degraded: true, advanced: false }),
          { status: 200 }
        )
      )
      .mockResolvedValue(
        new Response(JSON.stringify({ done: true, advanced: true }), {
          status: 200,
        })
      );
    vi.stubGlobal('fetch', fetchMock);
    const { unmount } = renderChatPage('saved-chat');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.focus(globalThis.window);
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: expect.arrayContaining(['saved-chat']),
    });
    unmount();
    vi.useRealTimers();
  });

  it('refreshes the mounted transcript when source readiness arrives after the old polling window', async () => {
    vi.useFakeTimers();
    setSearchParams(new URLSearchParams('from=onboarding'));
    let ticks = 0;
    const fetchMock = vi.fn(async (_url: string) => {
      ticks += 1;
      const ready = ticks >= 13;
      return new Response(
        JSON.stringify({
          done: ready,
          advanced: ready,
          missing: false,
          disabled: false,
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const { unmount } = renderChatPage('saved-chat');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: expect.arrayContaining(['saved-chat']),
    });
    expect(
      fetchMock.mock.calls.every(
        call => call[0] === '/api/onboarding/presence-build'
      )
    ).toBe(true);
    unmount();
    vi.useRealTimers();
  });

  it('announces welcome chat bootstrap progress without changing layout', async () => {
    setSearchParams(new URLSearchParams('from=onboarding'));
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {}))
    );

    renderChatPage();

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Starting your onboarding chat.'
    );
  });

  it('does not show a destructive toast after welcome chat bootstrap retries exhaust', async () => {
    vi.useFakeTimers();
    setSearchParams(new URLSearchParams('from=onboarding'));
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(null, {
            status: 503,
            statusText: 'Service Unavailable',
          })
        )
      )
    );

    renderChatPage();

    // 1500 + 3000 + 5000ms retry delays, plus buffer for fetch microtasks.
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.runOnlyPendingTimersAsync();

    expect(mockErrorNotification).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });
}

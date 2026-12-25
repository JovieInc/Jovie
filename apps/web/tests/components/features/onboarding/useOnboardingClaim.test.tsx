import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLAIM_TIMEOUT_MS } from '@/components/features/onboarding/useOnboardingClaim';
import { clearPlanIntent, setPlanIntent } from '@/lib/auth/plan-intent';
import {
  ClaimHarness,
  jsonResponse,
  renderClaimHarness,
} from './useOnboardingClaim.test-harness';

const { replaceMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({
    isLoaded: true,
    isSignedIn: true,
    userId: 'user_dev_creator',
  }),
}));

describe('useOnboardingClaim', () => {
  it('continues the selected monthly plan after admission', async () => {
    setPlanIntent('pro', 'month');
    try {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse({ claimed: 1, readyForCheckout: true })
          )
      );
      render(renderClaimHarness(0));
      await waitFor(() =>
        expect(replaceMock).toHaveBeenCalledWith(
          '/onboarding/checkout?plan=pro&interval=month&source=intent'
        )
      );
    } finally {
      clearPlanIntent();
    }
  });
  it('does not reclaim or redirect a restored account-owned conversation on mount or later turns', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { rerender } = render(<ClaimHarness trigger={0} enabled={false} />);
    rerender(<ClaimHarness trigger={2} enabled={false} />);
    expect(screen.getByTestId('claim-status')).toHaveTextContent('idle');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps conflict recovery available while a later claim check is pending', async () => {
    let complete: (response: Response) => void = () => {};
    const pending = new Promise<Response>(resolve => {
      complete = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { errorCode: 'SPOTIFY_IDENTITY_CONFLICT' },
          { status: 409 }
        )
      )
      .mockReturnValueOnce(pending);
    vi.stubGlobal('fetch', fetchMock);
    const { rerender } = render(renderClaimHarness(0));
    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent(
        'identity-conflict'
      )
    );
    rerender(renderClaimHarness(1));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('claim-status')).toHaveTextContent(
      'identity-conflict'
    );
    expect(replaceMock).not.toHaveBeenCalled();
    await act(async () =>
      complete(
        jsonResponse(
          { errorCode: 'SPOTIFY_IDENTITY_CONFLICT' },
          { status: 409 }
        )
      )
    );
    expect(screen.getByTestId('claim-status')).toHaveTextContent(
      'identity-conflict'
    );
  });

  it.each([true, false])(
    'keeps an identity conflict recoverable without checkout or a false reservation (pending=%s)',
    async pending => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(
          pending
            ? {
                claimed: 1,
                waitlist: { entryId: 'receipt' },
                profileError: { errorCode: 'SPOTIFY_IDENTITY_CONFLICT' },
              }
            : { errorCode: 'SPOTIFY_IDENTITY_CONFLICT' },
          { status: pending ? 200 : 409 }
        )
      );
      vi.stubGlobal('fetch', fetchMock);
      const { rerender } = render(renderClaimHarness(0));
      await waitFor(() =>
        expect(screen.getByTestId('claim-status')).toHaveTextContent(
          'identity-conflict'
        )
      );
      expect(replaceMock).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      fetchMock.mockResolvedValue(
        jsonResponse({
          claimed: 1,
          alreadyClaimed: true,
          readyForCheckout: true,
          profile: {
            profileId: 'profile_1',
            handle: 'testcreator',
            status: 'created',
          },
        })
      );
      rerender(renderClaimHarness(1));
      await waitFor(() =>
        expect(replaceMock).toHaveBeenCalledWith('/onboarding/checkout')
      );
    }
  );

  it('keeps saving, then opens checkout, when the signup checks answer late', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ claimed: 1, admissionPending: true })
      )
      .mockResolvedValue(
        jsonResponse({
          claimed: 0,
          alreadyClaimed: true,
          readyForCheckout: true,
        })
      );
    vi.stubGlobal('fetch', fetchMock);
    render(renderClaimHarness(0));
    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent(
        'retry-after-webhook'
      )
    );
    expect(replaceMock).not.toHaveBeenCalled();
    await waitFor(
      () => expect(replaceMock).toHaveBeenCalledWith('/onboarding/checkout'),
      { timeout: 4_000 }
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a signed-in dev user claim after completed chat activity', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ claimed: 0 }));
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('no-op')
    );
    const initialAttemptCount = fetchMock.mock.calls.length;
    expect(initialAttemptCount).toBeGreaterThanOrEqual(1);
    expect(replaceMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(
      jsonResponse({
        claimed: 1,
        readyForCheckout: true,
        profile: {
          profileId: 'profile_1',
          handle: 'testcreator',
          status: 'created',
        },
      })
    );
    rerender(renderClaimHarness(1));

    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(initialAttemptCount)
    );
    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith('/onboarding/checkout')
    );
  });

  it.each([
    [{ claimed: 1 }, 'no-op'],
    [{ claimed: 0, alreadyClaimed: true }, 'no-op'],
    [
      {
        claimed: 1,
        profile: { profileId: null, handle: null, status: 'skipped' },
      },
      'no-op',
    ],
  ] as const)(
    'stays on /start when the claim returns ownership without a terminal handoff (JOV-8068 / ONB-38): %j',
    async (body, expectedStatus) => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(body));
      vi.stubGlobal('fetch', fetchMock);

      render(renderClaimHarness(0));

      await waitFor(() =>
        expect(screen.getByTestId('claim-status')).toHaveTextContent(
          expectedStatus
        )
      );
      expect(replaceMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalledWith('/onboarding/checkout');
      expect(replaceMock).not.toHaveBeenCalledWith('/waitlist');
    }
  );

  it('claims on mount without navigating, then hands off once the server reports readyForCheckout', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ claimed: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(renderClaimHarness(0));

    // The founder-reported mount claim must not redirect to checkout.
    // ONB-38: ownership-without-handoff is labeled no-op (stalled honesty).
    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('no-op')
    );
    expect(replaceMock).not.toHaveBeenCalled();

    // A later turn completed the interview — the next claim resolves the
    // server-verified handoff and only then navigates.
    fetchMock.mockResolvedValue(
      jsonResponse({
        claimed: 0,
        alreadyClaimed: true,
        readyForCheckout: true,
        profile: {
          profileId: 'profile_1',
          handle: 'testcreator',
          status: 'created',
        },
      })
    );
    rerender(renderClaimHarness(1));

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith('/onboarding/checkout')
    );
  });

  it('fires exactly one POST /api/onboarding/claim per claimTrigger value (JOV-2203 dedupe guard)', async () => {
    // Simulate a slow fetch so that multiple effect re-runs can overlap.
    // Without the inflightTriggersRef guard, a second effect re-run
    // (e.g. triggered by a Clerk auth state update) would start a second
    // fetch before the first one resolves.
    let resolveFetch!: (value: Response) => void;
    const slowFetchPromise = new Promise<Response>(resolve => {
      resolveFetch = resolve;
    });
    const fetchMock = vi.fn().mockReturnValue(slowFetchPromise);
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(renderClaimHarness(0));

    // Trigger a second render with the same claimTrigger (simulates Clerk
    // auth state change while the first fetch is still in-flight).
    rerender(renderClaimHarness(0));
    rerender(renderClaimHarness(0));

    // Resolve the pending fetch (ownership without handoff → no-op / ONB-38).
    resolveFetch(jsonResponse({ claimed: 1 }));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('no-op')
    );

    // Only one fetch must have been dispatched for trigger=0.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/onboarding/claim',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('fails closed on 403 ownership rejection without navigating to checkout', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: 'Forbidden', errorCode: 'FORBIDDEN' },
          { status: 403 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('error')
    );
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('routes to the waitlist receipt only when the claim returns a durable entry id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        claimed: 1,
        waitlist: {
          entryId: 'entry-1',
          status: 'waitlisted',
          outcome: 'waitlisted_gate_on',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('claimed')
    );
    expect(replaceMock).toHaveBeenCalledWith('/waitlist');
    expect(replaceMock).not.toHaveBeenCalledWith('/onboarding/checkout');
  });

  it('keeps missing durable artist data in the same /start conversation as intake-required (ONB-40)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        claimed: 0,
        waitlistIntakeRequired: true,
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent(
        'intake-required'
      )
    );
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('retries claim after the next natural-language turn when artist identity was missing', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        claimed: 0,
        waitlistIntakeRequired: true,
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent(
        'intake-required'
      )
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue(
      jsonResponse({
        claimed: 1,
        waitlist: {
          entryId: 'entry-1',
          status: 'waitlisted',
          outcome: 'waitlisted_gate_on',
        },
      })
    );
    rerender(renderClaimHarness(1));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('claimed')
    );
    expect(replaceMock).toHaveBeenCalledWith('/waitlist');
    expect(replaceMock).not.toHaveBeenCalledWith('/onboarding/checkout');
  });

  it('fails closed without navigation when the waitlist write returns no receipt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: 'Waitlist request could not be saved',
          errorCode: 'WAITLIST_SAVE_FAILED',
        },
        { status: 500 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('error')
    );
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('settles to error when claim fetch hangs past timeout (ONB-42)', async () => {
    const fetchMock = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            reject(new Error('expected AbortSignal on claim fetch'));
            return;
          }
          if (signal.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          signal.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true }
          );
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    const timeoutSpy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms: number) => {
        expect(ms).toBe(CLAIM_TIMEOUT_MS);
        const controller = new AbortController();
        queueMicrotask(() => controller.abort());
        return controller.signal;
      });

    render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('error')
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(timeoutSpy).toHaveBeenCalledWith(CLAIM_TIMEOUT_MS);
    timeoutSpy.mockRestore();
  });

  it('fires exactly one POST per unique claimTrigger and does not fire again for the same trigger after completion', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ claimed: 0 }));
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(renderClaimHarness(0));

    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('no-op')
    );
    // Exactly one call for trigger=0.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Re-render with the same trigger — must NOT fire again (already completed).
    rerender(renderClaimHarness(0));
    rerender(renderClaimHarness(0));

    // Give React time to settle any effects.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Advance to trigger=1 — must fire exactly once (after handoff paint deferral).
    // Status may still read `no-op` from trigger=0 until the deferred pending
    // flip, so assert the second POST rather than the stale terminal label.
    fetchMock.mockResolvedValue(jsonResponse({ claimed: 1 }));
    rerender(renderClaimHarness(1));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('no-op')
    );
  });

  it('releases inflightTriggersRef when cancelled mid-flight so re-enabling can complete claim', async () => {
    let resolveFirst!: (value: Response) => void;
    const firstPromise = new Promise<Response>(resolve => {
      resolveFirst = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(firstPromise)
      .mockResolvedValueOnce(jsonResponse({ claimed: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<ClaimHarness trigger={0} enabled={true} />);
    // ONB-50: fetch starts only after Keep handoff paint deferral.
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    rerender(<ClaimHarness trigger={0} enabled={false} />);
    resolveFirst(jsonResponse({ claimed: 1 }));

    rerender(<ClaimHarness trigger={0} enabled={true} />);
    await waitFor(() =>
      expect(screen.getByTestId('claim-status')).toHaveTextContent('no-op')
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

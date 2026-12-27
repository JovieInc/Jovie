import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileVisitTracking } from '@/components/organisms/hooks/useProfileTracking';

const { mutateMock } = vi.hoisted(() => ({
  mutateMock: vi.fn(),
}));

vi.mock('@/lib/queries/useTrackingMutation', () => ({
  useTrackingMutation: vi.fn(() => ({
    mutate: mutateMock,
  })),
}));

describe('useProfileVisitTracking', () => {
  const originalTestBuild = process.env.NEXT_PUBLIC_TEST_BUILD;

  beforeEach(() => {
    mutateMock.mockReset();
    document.cookie = 'jv_cc_required=0; path=/';
    Object.defineProperty(document, 'referrer', {
      value: 'https://example.com/source',
      configurable: true,
    });
    window.history.replaceState(
      null,
      '',
      '/test-artist?utm_source=ig&utm_medium=social'
    );
  });

  afterEach(() => {
    document.cookie = 'jv_cc_required=; max-age=0; path=/';
    localStorage.removeItem('jv_cc');
    vi.unstubAllGlobals();
    process.env.NEXT_PUBLIC_TEST_BUILD = originalTestBuild;
  });

  it.each([true, false])(
    'counts only a live opt-in on the first page (marketing=%s)',
    marketing => {
      process.env.NEXT_PUBLIC_TEST_BUILD = 'false';
      document.cookie = 'jv_cc_required=1; path=/';
      let notify = () => {};
      vi.stubGlobal('JVConsent', {
        onChange: (callback: () => void) => {
          notify = callback;
          return () => {};
        },
      });
      window.history.replaceState(
        null,
        '',
        '/fixture?utm_campaign=entry&key=private'
      );
      renderHook(() => useProfileVisitTracking('artist-123'));
      // The public profile normalizes the address before the banner is answered.
      window.history.replaceState(null, '', '/fixture');
      expect(mutateMock).not.toHaveBeenCalled();
      localStorage.setItem(
        'jv_cc',
        JSON.stringify({ essential: true, analytics: marketing, marketing })
      );
      act(() => notify());
      act(() => notify());
      expect(mutateMock).toHaveBeenCalledTimes(marketing ? 1 : 0);
      if (marketing) {
        expect(mutateMock).toHaveBeenCalledWith(
          expect.objectContaining({
            utmParams: { campaign: 'entry' },
          })
        );
      }
    }
  );

  it('reuses a delivery key across token refreshes but not a new arrival', () => {
    process.env.NEXT_PUBLIC_TEST_BUILD = 'false';
    const { rerender, unmount } = renderHook(
      (token: string) => useProfileVisitTracking('artist-123', token),
      { initialProps: 'token-a' }
    );
    rerender('token-b');
    unmount();
    renderHook(() => useProfileVisitTracking('artist-123', 'token-b'));
    const ids = mutateMock.mock.calls.map(([payload]) => payload.arrivalId);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toEqual(ids[1]);
    expect(ids[2]).not.toEqual(ids[1]);
  });

  it('skips visit tracking in test builds', async () => {
    process.env.NEXT_PUBLIC_TEST_BUILD = 'true';

    renderHook(() => useProfileVisitTracking('artist-123', 'token-123'));

    await waitFor(() => {
      expect(mutateMock).not.toHaveBeenCalled();
    });
  });

  it('tracks profile visits in release builds', async () => {
    process.env.NEXT_PUBLIC_TEST_BUILD = 'false';

    renderHook(() => useProfileVisitTracking('artist-123', 'token-123'));

    await waitFor(() => {
      expect(mutateMock).toHaveBeenCalledWith({
        arrivalId: expect.any(String),
        profileId: 'artist-123',
        referrer: 'https://example.com/source',
        trackingToken: 'token-123',
        utmParams: {
          source: 'ig',
          medium: 'social',
        },
      });
    });
  });

  it('sends one visit and no unused token request without a server token', () => {
    process.env.NEXT_PUBLIC_TEST_BUILD = 'false';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      renderHook(() => useProfileVisitTracking('artist-123'));
      expect(mutateMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('skips visit + visit-token calls for the demo profile (JOV-4932)', async () => {
    // Demo previews have no backing profile row — both audience endpoints
    // reject demo-profile with 400 and visits would pollute analytics.
    process.env.NEXT_PUBLIC_TEST_BUILD = 'false';
    const { DEMO_PROFILE_ID } = await import('@/lib/demo-personas');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderHook(() => useProfileVisitTracking(DEMO_PROFILE_ID));

    await waitFor(() => {
      expect(mutateMock).not.toHaveBeenCalled();
    });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

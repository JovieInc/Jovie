import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCaptureDismissalStatus,
  handleCaptureDismissalResponse,
  invalidateCaptureDismissalStatus,
} from './capture-dismissal-client';

// Regression: ISSUE-001 — PAC card and inline notifications CTA each fired
// their own GET /api/profile/capture-dismissal on page load, doubling the
// request (and the server-side session counter) per view.
// Found by /qa on 2026-07-20
// Report: .gstack/qa-reports/qa-report-localhost-3101-2026-07-20.md

const ARTIST_ID = '8473a72f-51a0-4ce0-8739-4facfd89a7a5';

function mockFetchOnce(payload: unknown, ok = true) {
  return vi.fn().mockResolvedValue({
    ok,
    json: () => Promise.resolve(payload),
  } as unknown as Response);
}

describe('getCaptureDismissalStatus', () => {
  beforeEach(() => {
    invalidateCaptureDismissalStatus(ARTIST_ID);
    globalThis.localStorage?.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('dedupes concurrent calls into one fetch per artist', async () => {
    const fetchMock = mockFetchOnce({ suppressed: false });
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([
      getCaptureDismissalStatus(ARTIST_ID),
      getCaptureDismissalStatus(ARTIST_ID),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/profile/capture-dismissal?artist_id=${ARTIST_ID}`,
      { credentials: 'same-origin' }
    );
    expect(a).toEqual({ suppressed: false });
    expect(b).toBe(a);
  });

  it('reads denied responses so the requests do not stay open', async () => {
    const status = new Response('Too Many Requests', { status: 429 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(status));
    expect(await getCaptureDismissalStatus(ARTIST_ID)).toBeNull();
    expect(status.bodyUsed).toBe(true);

    const dismissal = new Response('Too Many Requests', { status: 429 });
    await handleCaptureDismissalResponse(ARTIST_ID, dismissal);
    expect(dismissal.bodyUsed).toBe(true);
  });

  it('serves repeat sequential calls from cache', async () => {
    const fetchMock = mockFetchOnce({ suppressed: true });
    vi.stubGlobal('fetch', fetchMock);

    await getCaptureDismissalStatus(ARTIST_ID);
    const again = await getCaptureDismissalStatus(ARTIST_ID);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ suppressed: true });
  });

  it('refetches after invalidation', async () => {
    const fetchMock = mockFetchOnce({ suppressed: true });
    vi.stubGlobal('fetch', fetchMock);

    await getCaptureDismissalStatus(ARTIST_ID);
    invalidateCaptureDismissalStatus(ARTIST_ID);
    await getCaptureDismissalStatus(ARTIST_ID);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('resolves null on non-OK responses without rejecting', async () => {
    const fetchMock = mockFetchOnce(null, false);
    vi.stubGlobal('fetch', fetchMock);

    await expect(getCaptureDismissalStatus(ARTIST_ID)).resolves.toBeNull();
  });

  it('resolves null on network failure without rejecting', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    await expect(getCaptureDismissalStatus(ARTIST_ID)).resolves.toBeNull();
  });

  it('preserves an accepted degraded dismissal across a cache reset and reload', async () => {
    const nextEligibleAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000 - 1_000
    ).toISOString();
    await handleCaptureDismissalResponse(
      ARTIST_ID,
      new Response(
        JSON.stringify({
          success: true,
          accepted: true,
          suppressed: true,
          persisted: false,
          degraded: true,
          nextEligibleAt,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    // A page reload clears the in-memory request cache but retains same-origin
    // storage. The degraded GET is neutral, so the client fallback must win.
    invalidateCaptureDismissalStatus(ARTIST_ID);
    const fetchMock = mockFetchOnce({
      success: true,
      suppressed: false,
      degraded: true,
      nextEligibleAt: null,
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getCaptureDismissalStatus(ARTIST_ID)).resolves.toEqual({
      suppressed: true,
      nextEligibleAt,
      degraded: true,
      clientFallback: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not persist an expired degraded acceptance', async () => {
    await handleCaptureDismissalResponse(
      ARTIST_ID,
      new Response(
        JSON.stringify({
          accepted: true,
          degraded: true,
          nextEligibleAt: new Date(Date.now() - 1_000).toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    invalidateCaptureDismissalStatus(ARTIST_ID);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    await expect(getCaptureDismissalStatus(ARTIST_ID)).resolves.toBeNull();
  });

  it('never fetches for the demo profile (no backing artist row)', async () => {
    // JOV-4932: demo previews (marketing phone mockups, dashboard previews)
    // render the profile UI with the built-in demo id; the endpoint rejects
    // it with 400 and pollutes production logs.
    const { DEMO_PROFILE_ID } = await import('@/lib/demo-personas');
    const fetchMock = mockFetchOnce({ suppressed: false });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      getCaptureDismissalStatus(DEMO_PROFILE_ID)
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

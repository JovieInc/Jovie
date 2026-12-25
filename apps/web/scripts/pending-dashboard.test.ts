// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_ARTIST_ID } from '@/lib/app-shell/e2e-dashboard-profile';
import { isProofBlockingPublication } from '@/lib/claim/claim-verification';
import { testArtistVisibility } from '@/lib/e2e/test-artist-visibility';
import { runPendingDashboard } from './pending-dashboard';

const probe = vi.hoisted(() => ({
  visit: vi.fn(),
  close: vi.fn(),
  get: vi.fn(),
  addCookies: vi.fn(),
  route: vi.fn(),
}));
vi.mock('@playwright/test', () => ({
  chromium: {
    launch: async () => ({
      close: probe.close,
      newContext: async () => ({
        route: probe.route,
        addCookies: probe.addCookies,
        request: { get: probe.get },
      }),
    }),
  },
}));
vi.mock('../tests/e2e/helpers/golden-path-pending-dashboard', () => ({
  expectPendingDashboard: probe.visit,
}));

const artist = {
  active: true,
  persona: 'creator-ready',
  userId: PENDING_ARTIST_ID,
};
describe('pending dashboard browser probe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('gives only the walk artist a private proof-blocked page', async () => {
    const now = new Date();
    const pending = await testArtistVisibility(artist.userId, now);
    expect(pending.isPublic).toBe(false);
    expect(isProofBlockingPublication(pending.settings)).toBe(true);
    expect(await testArtistVisibility('other', now)).toEqual({
      isPublic: true,
      settings: {},
    });
  });
  it.each([{ persona: 'admin' }, { active: false }, { userId: 'other' }])(
    'refuses a mismatched session %j',
    async mismatch => {
      probe.get.mockResolvedValue({
        ok: () => true,
        json: async () => ({ ...artist, ...mismatch }),
      });
      await expect(runPendingDashboard()).rejects.toThrow();
      expect(probe.visit).not.toHaveBeenCalled();
      expect(probe.close).toHaveBeenCalledOnce();
    }
  );
  it('visits once with the signed-in artist and closes the browser', async () => {
    probe.get.mockResolvedValue({ ok: () => true, json: async () => artist });
    await runPendingDashboard();
    expect(probe.addCookies).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          name: '__e2e_test_persona',
          value: 'creator-ready',
        }),
        expect.objectContaining({
          name: '__e2e_test_user_id',
          value: artist.userId,
        }),
      ])
    );
    expect(probe.visit).toHaveBeenCalledOnce();
    expect(probe.close).toHaveBeenCalledOnce();
  });
});

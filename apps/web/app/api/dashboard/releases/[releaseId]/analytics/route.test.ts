// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { GET } from './route';

const results = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db/queries/release-results', () => ({
  getReleaseResults: results,
}));
vi.mock('@/lib/auth/session', () => ({
  getCurrentUserProfile: async () => ({ id: 'artist' }),
}));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: async () => ({
    isAuthenticated: true,
    billingVerification: 'verified',
    canAccessAdvancedAnalytics: false,
  }),
}));
vi.mock('@/lib/discography/queries', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));

it('refuses direct Free requests before querying release results', async () => {
  const response = await GET(
    new Request(
      'https://example.test/api/dashboard/releases/song/analytics?report=launch'
    ),
    { params: Promise.resolve({ releaseId: 'song' }) }
  );
  expect(response.status).toBe(403);
  expect(results).not.toHaveBeenCalled();
});

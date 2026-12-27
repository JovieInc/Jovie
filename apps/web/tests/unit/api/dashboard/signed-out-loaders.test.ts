import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as activity } from '@/app/api/dashboard/activity/recent/route';
import { GET as analytics } from '@/app/api/dashboard/analytics/route';
import { GET as members } from '@/app/api/dashboard/audience/members/route';
import { GET as groups } from '@/app/api/dashboard/audience/source-groups/route';
import { GET as links } from '@/app/api/dashboard/audience/source-links/route';
import { GET as monetization } from '@/app/api/dashboard/monetization-summary/route';
import { GET as pixels } from '@/app/api/dashboard/pixels/route';
import { GET as photos } from '@/app/api/dashboard/press-photos/route';
import { GET as profile } from '@/app/api/dashboard/profile/route';
import { UnauthorizedSessionError } from '@/lib/auth/session';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  report: vi.fn(),
  log: vi.fn(),
}));
vi.mock('@/lib/auth/session', async original => ({
  ...(await original<typeof import('@/lib/auth/session')>()),
  requireAuth: mocks.session,
  withDbSession: mocks.session,
  withDbSessionTx: mocks.session,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.report }));
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.report }));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: mocks.log } }));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: async () => ({ canAccessAdPixels: true }),
}));
vi.mock('@/app/app/(shell)/dashboard/actions', () => ({}));

describe.each([
  ['activity/recent', activity],
  ['analytics', analytics],
  ['audience/members', members],
  ['audience/source-groups', groups],
  ['audience/source-links', links],
  ['monetization-summary', monetization],
  ['pixels', pixels],
  ['press-photos', photos],
  ['profile', profile],
] as const)('dashboard GET %s', (path, get) => {
  const request = () =>
    new NextRequest(
      'https://example.com/api/dashboard/' + path + '?profileId=profile_123'
    );
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('returns a quiet, uncached 401 for a signed-out session', async () => {
    mocks.session.mockRejectedValueOnce(new UnauthorizedSessionError());
    const response = await get(request());
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.report).not.toHaveBeenCalled();
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it('reports unexpected failures even with the same message', async () => {
    mocks.session.mockRejectedValueOnce(new Error('Unauthorized'));
    expect((await get(request())).status).toBe(500);
    expect(mocks.report).toHaveBeenCalledOnce();
  });
});

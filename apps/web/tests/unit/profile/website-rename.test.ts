import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from '@/app/api/dashboard/social-links/route.patch';
import { BASE_URL } from '@/constants/domains';

const { select, set, returning, invalidate } = vi.hoisted(() => ({
  select: vi.fn(),
  set: vi.fn(),
  returning: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (fn: (tx: unknown, id: string) => unknown) =>
    fn({ select, update: () => ({ set }) }, 'owner'),
}));
vi.mock('@/lib/db/queries/shared', () => ({
  getAuthenticatedProfile: async () => ({ usernameNormalized: 'luneauxpins' }),
}));
vi.mock('@/lib/cache', () => ({ invalidateSocialLinksCache: invalidate }));
vi.mock('@/lib/db/social-links-sync', () => ({
  syncPrimaryMusicUrlsFromSocialLinks: vi.fn(),
}));
vi.mock(
  '@/app/api/dashboard/social-links/route.shared',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/app/api/dashboard/social-links/route.shared')
    >()),
    applyRateLimiting: async () => ({ allowed: true, headers: {} }),
    enforceLinksMutationAccess: async () => null,
  })
);

const profileId = '00000000-0000-4000-8000-000000000001';
const linkId = '00000000-0000-4000-8000-000000000002';
function rename(isActive: boolean, displayText?: string) {
  const link = {
    id: linkId,
    platform: 'website',
    state: 'active',
    version: 4,
    isActive,
    url: `${BASE_URL}/out/w_abcdefghijklmnop`,
  };
  select.mockReturnValue({
    from: () => ({ where: () => ({ limit: async () => [link] }) }),
  });
  return PATCH(
    new Request('https://app.example/api/dashboard/social-links', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId,
        linkId,
        expectedVersion: 4,
        action: 'accept',
        displayText,
      }),
    })
  );
}

describe('checked website renaming', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    set.mockReturnValue({ where: () => ({ returning }) });
    returning.mockResolvedValue([{ id: linkId }]);
  });
  it('updates the label and version without changing visibility', async () => {
    const result = await rename(true, 'Billets');
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      version: 5,
      link: { displayText: 'Billets' },
    });
    expect(set).toHaveBeenCalledWith({
      displayText: 'Billets',
      version: 5,
      updatedAt: expect.any(Date),
    });
    expect(invalidate).toHaveBeenCalledWith(profileId, 'luneauxpins');
  });
  it('does not reactivate a hidden website by accepting or renaming it', async () => {
    expect((await rename(false)).status).toBe(400);
    expect((await rename(false, 'Billets')).status).toBe(400);
    expect(set).not.toHaveBeenCalled();
  });
  it('reports a lost version race instead of confirming a rename', async () => {
    returning.mockResolvedValueOnce([]);
    expect((await rename(true, 'Billets')).status).toBe(409);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

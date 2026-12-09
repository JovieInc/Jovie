import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/ingestion/magic-profile-avatar', () => ({
  maybeSetProfileAvatarFromLinks: vi.fn(),
}));
vi.mock('@/lib/team/approvals', () => ({
  authorizeRiskyProfileAction: vi.fn(),
}));

const PROFILE_ID = '00000000-0000-4000-8000-000000000001';

describe('Subs dashboard link persistence', () => {
  it('persists a canonical Subs destination with the existing publication state', async () => {
    const { buildSocialLinksInsertPayload, processLinkValidation } =
      await import('@/app/api/dashboard/social-links/route.shared');
    const draft = {
      platform: 'subs',
      url: 'https://www.subs.com/Artist/?utm_source=share',
      state: 'suggested' as const,
    };
    expect(processLinkValidation([draft])).toEqual({ ok: true });
    expect(
      processLinkValidation([
        { platform: 'website', url: 'https://pro.subs.com/sso' },
      ])
    ).toMatchObject({ ok: false });
    expect(
      processLinkValidation([
        { platform: 'subs', url: 'https://example.com/artist' },
      ])
    ).toMatchObject({ ok: false });

    const { payload } = buildSocialLinksInsertPayload(
      [draft],
      PROFILE_ID,
      'artist',
      1
    );
    expect(payload).toEqual([
      expect.objectContaining({
        platform: 'subs',
        platformType: 'social',
        url: 'https://subs.com/artist',
        state: 'suggested',
        isActive: false,
        verificationStatus: 'unverified',
        verificationToken: null,
      }),
    ]);
  });
});

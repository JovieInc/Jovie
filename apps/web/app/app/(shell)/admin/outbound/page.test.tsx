import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_LEGACY_REDIRECT_MAP } from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ redirect: redirectMock }));
vi.mock('@/lib/admin/page-access', () => ({
  requireCurrentAdminPageAccess: vi.fn().mockResolvedValue(undefined),
}));

describe('/app/ov/outbound', () => {
  beforeEach(() => {
    redirectMock.mockReset();
  });

  it('redirects to growth outreach per the legacy redirect map', async () => {
    const { default: AdminOutboundRedirectPage, metadata } = await import(
      './page'
    );
    await AdminOutboundRedirectPage({ searchParams: Promise.resolve({}) });

    expect(redirectMock).toHaveBeenCalledWith(
      ADMIN_LEGACY_REDIRECT_MAP[APP_ROUTES.ADMIN_OUTBOUND].href
    );
    expect(metadata.robots).toMatchObject({ index: false });
  });
});

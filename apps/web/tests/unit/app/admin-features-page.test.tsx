import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock('@/lib/admin/page-access', () => ({
  requireCurrentAdminPageAccess: mocks.auth,
}));
vi.mock('next/navigation', () => ({
  redirect: mocks.redirect,
}));

import Page from '@/app/app/(shell)/admin/features/page';
import { ADMIN_LEGACY_REDIRECT_MAP } from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';

describe('Admin features compatibility redirect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue('admin');
    mocks.redirect.mockImplementation(() => {
      throw new Error('NEXT_REDIRECT');
    });
  });

  it('redirects into the feature registry workspace', async () => {
    await expect(Page()).rejects.toThrow('NEXT_REDIRECT');
    expect(mocks.redirect).toHaveBeenCalledWith(
      ADMIN_LEGACY_REDIRECT_MAP[APP_ROUTES.ADMIN_FEATURES].href
    );
  });

  it('does not read flag data after permission is denied', async () => {
    mocks.auth.mockRejectedValue(new Error('denied'));
    await expect(Page()).rejects.toThrow('denied');
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

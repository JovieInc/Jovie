import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

const { redirectMock } = vi.hoisted(() => ({
  redirectMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
}));

describe('settings page aliases', () => {
  it('redirects the retired artist-profile settings page to Profile', async () => {
    const { default: LegacyArtistProfilePage } = await import(
      '../../../app/app/(shell)/settings/artist-profile/page'
    );
    LegacyArtistProfilePage();
    expect(redirectMock).toHaveBeenCalledWith(APP_ROUTES.SETTINGS_PROFILE);
  });

  it('redirects the settings root to the canonical account settings page', async () => {
    const { default: SettingsPage } = await import(
      '../../../app/app/(shell)/settings/page'
    );

    SettingsPage();

    expect(redirectMock).toHaveBeenCalledWith(APP_ROUTES.SETTINGS_ACCOUNT);
  });

  it('redirects legacy notifications settings to account verification anchor', async () => {
    redirectMock.mockClear();
    const { default: SettingsNotificationsPage } = await import(
      '../../../app/app/(shell)/settings/notifications/page'
    );
    SettingsNotificationsPage();
    expect(redirectMock).toHaveBeenCalledWith(
      `${APP_ROUTES.SETTINGS_ACCOUNT}#notifications`
    );
  });

  it('keeps profile settings on the shared shell route context path', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'app/app/(shell)/settings/profile/page.tsx'),
      'utf8'
    );

    expect(source).toContain('loadAppShellRouteContext');
    expect(source).not.toContain('getDashboardDataEssential');
    expect(source).not.toMatch(/\bgetDashboardData\(/);
  });
});

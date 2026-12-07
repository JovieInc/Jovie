import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { isAccountLevelSettingsRoute } from './account-level-settings-routes';

describe('isAccountLevelSettingsRoute', () => {
  it.each([
    APP_ROUTES.SETTINGS_BILLING,
    `${APP_ROUTES.SETTINGS_BILLING}/invoices`,
    APP_ROUTES.SETTINGS_ACCOUNT,
    APP_ROUTES.SETTINGS_DATA_PRIVACY,
    APP_ROUTES.SETTINGS_DELETE_ACCOUNT,
  ])('treats %s as account-level', pathname => {
    expect(isAccountLevelSettingsRoute(pathname)).toBe(true);
  });

  it.each([
    null,
    APP_ROUTES.SETTINGS,
    APP_ROUTES.SETTINGS_PROFILE,
    `${APP_ROUTES.SETTINGS_BILLING}-extra`,
    APP_ROUTES.CHAT,
  ])('does not treat %s as account-level', pathname => {
    expect(isAccountLevelSettingsRoute(pathname)).toBe(false);
  });
});

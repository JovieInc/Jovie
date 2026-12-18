import { APP_ROUTES } from '@/constants/routes';

/**
 * Account-level settings that never depend on a creator profile. A paid
 * account that has not claimed a profile yet must still be able to see and
 * manage its plan, account and data here (JOV-16647).
 */
const ACCOUNT_LEVEL_SETTINGS_ROUTES: readonly string[] = [
  APP_ROUTES.SETTINGS_BILLING,
  APP_ROUTES.SETTINGS_ACCOUNT,
  APP_ROUTES.SETTINGS_DATA_PRIVACY,
  APP_ROUTES.SETTINGS_DELETE_ACCOUNT,
];

export function isAccountLevelSettingsRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return ACCOUNT_LEVEL_SETTINGS_ROUTES.some(
    route => pathname === route || pathname.startsWith(`${route}/`)
  );
}

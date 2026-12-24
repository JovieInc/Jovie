import { APP_ROUTES } from '@/constants/routes';
import { parseDoorKey } from './doors';

/**
 * Launch/core routes (contract §1.16, JOV-17792): sign-up, sign-in, checkout
 * and billing. These never resolve hidden, and the door registry may not gate
 * them (`scripts/company-guards/door-registration-check.mjs`). Entitlements
 * can still lock a core door; nothing can hide it.
 */
export const CORE_ROUTE_PATHS: readonly string[] = Object.freeze([
  APP_ROUTES.SIGNUP,
  APP_ROUTES.SIGNIN,
  APP_ROUTES.ONBOARDING_CHECKOUT,
  APP_ROUTES.BILLING,
  APP_ROUTES.SETTINGS_BILLING,
]);

export function isCoreRoutePath(path: string): boolean {
  return CORE_ROUTE_PATHS.some(
    core => path === core || path.startsWith(`${core}/`)
  );
}

export function isCoreDoor(door: string): boolean {
  const parsed = parseDoorKey(door);
  return parsed?.kind === 'route' && isCoreRoutePath(parsed.id);
}

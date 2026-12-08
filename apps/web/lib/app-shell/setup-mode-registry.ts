import { APP_ROUTES } from '@/constants/routes';

/**
 * Setup-mode chrome flags for guided onboarding inside AuthShell.
 * Machine copy: `apps/web/data/surfaceIa/registry.json` → `setupMode`.
 */
export const APP_SHELL_SETUP_MODE_FLAGS = {
  hidePrimaryNavigation: true,
  hideHeaderSearch: true,
  hideProfileCompletionWidget: true,
  breadcrumbLabel: 'Set up',
} as const;

export type AppShellSetupModeFlags = typeof APP_SHELL_SETUP_MODE_FLAGS;

type SetupModeRouteRule = Readonly<{
  matches: (pathname: string) => boolean;
}>;

const SETUP_ROUTE_PREFIX = `${APP_ROUTES.SETUP}/`;

const SETUP_MODE_ROUTE_RULES: readonly SetupModeRouteRule[] = [
  {
    matches: pathname =>
      pathname === APP_ROUTES.SETUP || pathname.startsWith(SETUP_ROUTE_PREFIX),
  },
];

function normalizePathname(pathname: string): string {
  return pathname.split('?')[0]?.split('#')[0] ?? pathname;
}

export function isAppShellSetupModePath(
  pathname: string | null | undefined
): boolean {
  if (!pathname) return false;
  const normalized = normalizePathname(pathname);
  return SETUP_MODE_ROUTE_RULES.some(rule => rule.matches(normalized));
}

export function resolveAppShellSetupMode(
  pathname: string | null | undefined
): AppShellSetupModeFlags | null {
  return isAppShellSetupModePath(pathname) ? APP_SHELL_SETUP_MODE_FLAGS : null;
}

import { APP_ROUTES } from '@/constants/routes';

/** DOM attribute routes declare via registry (`primaryFocusTarget` id). */
export const PRIMARY_FOCUS_TARGET_ATTR = 'data-primary-focus-target';

/**
 * Closed-world primary-focus targets for authenticated app-shell routes.
 * Machine copy: `apps/web/data/surfaceIa/registry.json` → `primaryFocus`.
 */
export const APP_SHELL_PRIMARY_FOCUS_TARGETS = {
  chatComposerInput: 'chat-composer-input',
  ovieListSearch: 'ovie-list-search',
} as const;

export type AppShellPrimaryFocusTargetId =
  (typeof APP_SHELL_PRIMARY_FOCUS_TARGETS)[keyof typeof APP_SHELL_PRIMARY_FOCUS_TARGETS];

type RoutePrimaryFocusRule = Readonly<{
  matches: (pathname: string) => boolean;
  primaryFocusTarget: AppShellPrimaryFocusTargetId;
}>;

const CHAT_ROUTE_PREFIX = `${APP_ROUTES.CHAT}/`;

/** First match wins; keep the list small and explicit per route slice. */
const ADMIN_LISTS_ROUTE_PREFIX = `${APP_ROUTES.ADMIN_LISTS}/`;

const ROUTE_PRIMARY_FOCUS_RULES: readonly RoutePrimaryFocusRule[] = [
  {
    matches: pathname =>
      pathname === APP_ROUTES.CHAT || pathname.startsWith(CHAT_ROUTE_PREFIX),
    primaryFocusTarget: APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput,
  },
  {
    matches: pathname =>
      pathname === APP_ROUTES.ADMIN_LISTS ||
      pathname.startsWith(ADMIN_LISTS_ROUTE_PREFIX),
    primaryFocusTarget: APP_SHELL_PRIMARY_FOCUS_TARGETS.ovieListSearch,
  },
];

export function resolveAppShellPrimaryFocusTarget(
  pathname: string | null | undefined
): AppShellPrimaryFocusTargetId | null {
  if (!pathname) return null;
  const normalized = pathname.split('?')[0]?.split('#')[0] ?? pathname;
  for (const rule of ROUTE_PRIMARY_FOCUS_RULES) {
    if (rule.matches(normalized)) return rule.primaryFocusTarget;
  }
  return null;
}

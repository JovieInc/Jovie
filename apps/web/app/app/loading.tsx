import { cookies, headers } from 'next/headers';
import { AppShellSkeleton } from '@/components/organisms/AppShellSkeleton';
import {
  APP_SHELL_MODE_HEADER,
  parseTrustedAppShellMode,
} from '@/lib/app-shell/mode';
import { resolveAppShellLoadingPath } from './(shell)/shell-route-matches';
import { resolveShellRouteSkeleton } from './(shell)/shell-route-skeleton';

/**
 * App root loading screen
 * Renders a skeleton of the full app shell (sidebar + header + content)
 * to prevent layout shift while the server layout and data resolve.
 *
 * Cold boot shows this boundary first, then the (shell) layout's Suspense
 * fallback. Both must draw the same route-shaped main and sidebar state, or
 * launch flickers between two skeletons (desktop startup flicker).
 */
export default async function AppLoading() {
  const [headerStore, cookieStore] = await Promise.all([headers(), cookies()]);
  const mode = parseTrustedAppShellMode(headerStore.get(APP_SHELL_MODE_HEADER));
  const pathname = resolveAppShellLoadingPath(
    headerStore.get('next-url'),
    headerStore.get('x-matched-path'),
    headerStore.get('x-invoke-path')
  );

  return (
    <AppShellSkeleton
      main={resolveShellRouteSkeleton(pathname)}
      sidebarCollapsed={cookieStore.get('sidebar:state')?.value === 'false'}
      brandVariant={mode === 'ov' ? 'ov' : 'jovie'}
    />
  );
}

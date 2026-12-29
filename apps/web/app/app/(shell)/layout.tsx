import * as Sentry from '@sentry/nextjs';
import '../../../styles/system-b-app.css';
import { cookies, headers } from 'next/headers';
import { redirect, unstable_rethrow } from 'next/navigation';
import { Suspense } from 'react';
import { OvieRouteUsageBeacon } from '@/components/features/admin/OvieRouteUsageBeacon';
import { TeleprompterStudioHost } from '@/components/features/teleprompter-studio/TeleprompterStudioHost';
import { AppShellSkeleton } from '@/components/organisms/AppShellSkeleton';
import { PageAccountBoundary } from '@/components/organisms/PageAccountBoundary';
import { NuqsProvider } from '@/components/providers/NuqsProvider';
import { APP_ROUTES } from '@/constants/routes';
import { ErrorBanner } from '@/features/feedback/ErrorBanner';
import { RECOVERY_COPY } from '@/features/feedback/recovery-contract';
import { JovieAuthUserSeed } from '@/hooks/useJovieAuth';
import {
  APP_SHELL_MODE_HEADER,
  parseTrustedAppShellMode,
} from '@/lib/app-shell/mode';
import { PersistentAudioBarLazy } from '@/lib/app-shell/PersistentAudioBarLazy';
import { canAccessAppShell } from '@/lib/auth/access-route-redirect';
import { buildAppShellSignInUrl } from '@/lib/auth/build-app-shell-signin-url';
import { getCachedAuth, getSessionUserSeed } from '@/lib/auth/cached';
import { resolveUserState } from '@/lib/auth/gate';
import { DashboardShellContent } from './DashboardShellContent';
import { requireAppShellModeAccess } from './shell-mode';
import {
  resolveAppShellLoadingPath,
  resolveAppShellRequestPath,
} from './shell-route-matches';
import { resolveShellRouteSkeleton } from './shell-route-skeleton';

export const runtime = 'nodejs';

function getFirstForwardedHeader(value: string | null): string | null {
  const firstValue = value?.split(',')[0]?.trim();
  return firstValue || null;
}

function resolveRequestOrigin(headerStore: Headers): string | null {
  const host =
    getFirstForwardedHeader(headerStore.get('x-forwarded-host')) ??
    getFirstForwardedHeader(headerStore.get('host'));
  if (!host) return null;

  const forwardedProto = getFirstForwardedHeader(
    headerStore.get('x-forwarded-proto')
  )?.toLowerCase();
  const protocol =
    forwardedProto === 'http' || forwardedProto === 'https'
      ? forwardedProto
      : host.startsWith('localhost') || host.startsWith('127.')
        ? 'http'
        : 'https';

  return `${protocol}://${host}`;
}

export default async function AppShellLayout({
  children,
}: {
  readonly children: React.ReactNode;
}) {
  try {
    const headerStorePromise = headers();
    const cookieStorePromise = cookies();

    // Auth check is fast — reads JWT from request headers, cached via React cache().
    // Must run before Suspense so unauthenticated users redirect immediately
    // instead of seeing a dashboard skeleton flash.
    const auth = await getCachedAuth();
    const headerStore = await headerStorePromise;
    const nextUrlHeader = headerStore.get('next-url');
    const pathname = resolveAppShellRequestPath(
      nextUrlHeader,
      headerStore.get('x-matched-path'),
      headerStore.get('x-invoke-path')
    );
    const loadingPathname = resolveAppShellLoadingPath(
      nextUrlHeader,
      headerStore.get('x-matched-path'),
      headerStore.get('x-invoke-path')
    );
    const mode = parseTrustedAppShellMode(
      headerStore.get(APP_SHELL_MODE_HEADER)
    );

    if (!auth.userId) {
      redirect(
        buildAppShellSignInUrl(nextUrlHeader, {
          origin: resolveRequestOrigin(headerStore),
        })
      );
    }

    // OV authorization is resolved before the shared shell/data tree is
    // returned. This keeps unauthorized RSC responses free of admin content
    // and gives the client its mode on the first render (no customer flash).
    await requireAppShellModeAccess(mode);

    const authResult = await resolveUserState({
      knownClerkUserId: auth.userId,
    });
    if (!canAccessAppShell(authResult.state)) {
      redirect(
        authResult.redirectTo ??
          buildAppShellSignInUrl(nextUrlHeader, {
            origin: resolveRequestOrigin(headerStore),
          })
      );
    }

    const sessionUser = await getSessionUserSeed();
    const audioPlayer = <PersistentAudioBarLazy />;
    const cookieStore = await cookieStorePromise;
    const sidebarDefaultOpen =
      cookieStore.get('sidebar:state')?.value !== 'false';

    // Pick the route-specific skeleton main slot.
    const routeMain = resolveShellRouteSkeleton(loadingPathname);

    // This fallback is for the first authenticated shell boot. The shell
    // segment intentionally has no loading.tsx: App Router then keeps the
    // current authenticated route visible for warm navigation instead of
    // replacing it with a route-shaped skeleton. Route-specific main slots
    // keep the first-boot geometry stable without creating a second layout.
    // Must match app/app/loading.tsx (verified by shell-route-skeleton.test.tsx).
    // Same main, same persisted sidebar
    // state) so cold boot never swaps between two different skeletons.
    const shellFallback = (
      <AppShellSkeleton
        main={routeMain}
        audioPlayer={audioPlayer}
        sidebarCollapsed={cookieStore.get('sidebar:state')?.value === 'false'}
        brandVariant={mode === 'ov' ? 'ov' : 'jovie'}
      />
    );

    // Ban check moved inside DashboardShellContent (runs in parallel with
    // shell data fetch). Banned users are 1-in-a-million — their experience
    // is not worth adding a blocking DB query to the critical path of every
    // dashboard page load for every user.

    // Stream the first shell boot while DashboardShellContent resolves
    // dashboard data + feature flags.
    // Mount NuqsProvider at the shell layer so every client component under
    // /app/(shell)/* (e.g. DashboardAudienceClient) has a NuqsAdapter context
    // during SSR and hydration, regardless of how CoreProviders resolves above.
    return (
      <NuqsProvider>
        {mode === 'ov' ? <OvieRouteUsageBeacon /> : null}
        <PageAccountBoundary
          accountId={auth.userId}
          sessionUserId={sessionUser?.id ?? null}
        >
          <TeleprompterStudioHost />
          <JovieAuthUserSeed user={sessionUser}>
            <Suspense fallback={shellFallback}>
              <DashboardShellContent
                userId={auth.userId}
                pathname={pathname}
                mode={mode}
                sidebarDefaultOpen={sidebarDefaultOpen}
              >
                {children}
              </DashboardShellContent>
            </Suspense>
          </JovieAuthUserSeed>
        </PageAccountBoundary>
      </NuqsProvider>
    );
  } catch (error) {
    unstable_rethrow(error);

    Sentry.captureException(error);

    // SAFETY: Error UI is self-contained - DO NOT render {children} here
    // as it would break context provider expectations (DashboardDataProvider, etc.)
    return (
      <div className='min-h-screen bg-base flex items-center justify-center px-6'>
        <div className='w-full max-w-md'>
          <ErrorBanner
            title='Dashboard failed to load'
            description='We could not load your workspace data. Try again, or return to Jovie.'
            actions={[
              {
                label: RECOVERY_COPY.retryLabel,
                href: APP_ROUTES.DASHBOARD,
                variant: 'primary',
              },
              {
                // ui-casing-allow: recovery action sentence case (Tim, 2026-09-28)
                label: 'Return to Jovie',
                href: '/',
                variant: 'secondary',
              },
            ]}
            testId='dashboard-error'
          />
        </div>
      </div>
    );
  }
}

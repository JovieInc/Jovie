'use client';

// @coverage-via apps/web/tests/components/providers/ClientProviders.interaction.test.tsx
import { TooltipProvider } from '@jovie/ui';
import React, { useMemo } from 'react';
import {
  JovieAuthDefaultsProvider,
  JovieAuthValuesProvider,
} from '@/hooks/useJovieAuth';
import type { ClientAuthBootstrap } from '@/lib/auth/dev-test-auth-types';
import { DesktopNavigationBridge } from '@/lib/desktop/desktop-navigation';
import { useDesktopAppBootSignal } from '@/lib/desktop/electron-bridge';
import type { ThemeMode } from '@/types';
import { CoreProviders } from './CoreProviders';
import { QueryProvider } from './QueryProvider';

/** Cancels the Electron shell boot watchdog after React mounts (JOV-3595). */
function DesktopAppBootSignal() {
  useDesktopAppBootSignal();
  return null;
}

interface ClientProvidersProps {
  readonly children: React.ReactNode;
  readonly authBootstrap?: ClientAuthBootstrap | null;
  readonly forceSignedOutDefaults?: boolean;
  readonly serverUserId?: Promise<string | null>;
  readonly initialThemeMode?: ThemeMode;
  readonly themeNonce?: string;
  readonly skipCoreProviders?: boolean;
}

interface WrappedProvidersOptions {
  children: React.ReactNode;
  initialThemeMode: ThemeMode;
  themeNonce?: string;
  skipCoreProviders: boolean;
}

function wrapWithCoreProviders({
  children,
  initialThemeMode,
  themeNonce,
  skipCoreProviders,
}: WrappedProvidersOptions) {
  const content = skipCoreProviders ? (
    <QueryProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryProvider>
  ) : (
    <CoreProviders initialThemeMode={initialThemeMode} themeNonce={themeNonce}>
      {children}
    </CoreProviders>
  );

  return content;
}

/**
 * Client providers root. Better Auth needs no vendor provider —
 * `authClient.useSession()` reads the session cookie. The context fan-out
 * from `useJovieAuth` still mounts once so `useUserSafe` / `useAuthSafe` /
 * `useSessionSafe` consumers keep working.
 *
 * `forceSignedOutDefaults` is for mock/DB-less/public-profile rendering
 * that must not subscribe to a live session.
 */
export function ClientProviders({
  children,
  authBootstrap = null,
  forceSignedOutDefaults = false,
  serverUserId,
  initialThemeMode = 'dark',
  themeNonce,
  skipCoreProviders = false,
}: ClientProvidersProps) {
  const wrappedChildren = wrapWithCoreProviders({
    children,
    initialThemeMode,
    themeNonce,
    skipCoreProviders,
  });
  const initialUser = useMemo(
    () =>
      authBootstrap?.isAuthenticated
        ? {
            id: authBootstrap.userId,
            email: authBootstrap.email,
            name: authBootstrap.fullName,
            username: authBootstrap.username,
          }
        : null,
    [authBootstrap]
  );

  if (forceSignedOutDefaults && !authBootstrap?.isAuthenticated) {
    return (
      <JovieAuthDefaultsProvider>
        <DesktopAppBootSignal />
        <DesktopNavigationBridge />
        {wrappedChildren}
      </JovieAuthDefaultsProvider>
    );
  }

  return (
    <JovieAuthValuesProvider
      initialUser={initialUser}
      serverUserId={serverUserId}
    >
      <DesktopAppBootSignal />
      <DesktopNavigationBridge />
      {wrappedChildren}
    </JovieAuthValuesProvider>
  );
}

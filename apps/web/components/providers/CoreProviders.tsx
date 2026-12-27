'use client';

import { TooltipProvider } from '@jovie/ui';
import { PacerProvider } from '@tanstack/react-pacer';
import { ThemeProvider } from 'next-themes';
import React, { useEffect, useMemo } from 'react';
import { env } from '@/lib/env-client';
import { useChunkErrorHandler } from '@/lib/hooks/useChunkErrorHandler';
import { useSkeletonClock } from '@/lib/hooks/useSkeletonClock';
import { usePublicPathname } from '@/lib/navigation/use-public-pathname';
import { PACER_TIMING } from '@/lib/pacer/hooks';
import { isThemeRoute } from '@/lib/theme/route-policy';
import { isFormElement } from '@/lib/utils/keyboard';
import { logger } from '@/lib/utils/logger';
import type { ThemeMode } from '@/types';
import { DeferredAnalytics } from './DeferredAnalytics';
import { LazyProviders } from './LazyProviders';
import { NuqsProvider } from './NuqsProvider';
import { QueryProvider } from './QueryProvider';

// Deferral delay shared by the keyboard-shortcut listeners and the monitoring
// chunk imports. 300ms gives the first-paint burst of work room to finish
// before we schedule optional side effects. Users do not press `/`,
// nor do monitoring chunks need to arrive, within this window of boot.
const BOOT_DEFERRED_WORK_DELAY_MS = 300;
const KEYBOARD_SHORTCUT_ATTACH_DELAY_MS = BOOT_DEFERRED_WORK_DELAY_MS;

function SearchKeyboardShortcut() {
  useEffect(() => {
    function getVisibleSearchField() {
      return Array.from(
        document.querySelectorAll<HTMLInputElement>(
          'input[data-app-search-field="true"]'
        )
      ).find(input => {
        if (input.disabled || input.readOnly) return false;
        return input.getClientRects().length > 0;
      });
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== '/') return;
      if (isFormElement(event.target)) return;

      const searchField = getVisibleSearchField();

      if (searchField) {
        event.preventDefault();
        searchField.focus();
        searchField.select();
        return;
      }

      const searchTrigger = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-app-search-trigger="true"]'
        )
      ).find(element => element.getClientRects().length > 0);

      if (!searchTrigger) return;

      event.preventDefault();
      searchTrigger.click();

      globalThis.requestAnimationFrame(() => {
        const promotedSearchField = getVisibleSearchField();
        promotedSearchField?.focus();
        promotedSearchField?.select();
      });
    }

    const attachHandle = setTimeout(() => {
      globalThis.addEventListener('keydown', handleKeyDown);
    }, KEYBOARD_SHORTCUT_ATTACH_DELAY_MS);

    return () => {
      clearTimeout(attachHandle);
      globalThis.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return null;
}

export interface CoreProvidersProps {
  readonly children: React.ReactNode;
  readonly initialThemeMode?: ThemeMode;
  readonly themeNonce?: string;
}

/**
 * Inner component that must be rendered inside QueryProvider.
 * This ensures hooks that depend on QueryClient context have access to it.
 */
function CoreProvidersInner({
  children,
  enableAnalytics,
  enableMonitoring,
  usePacer,
  initialThemeMode,
  themeEnabled,
  themeNonce,
}: {
  children: React.ReactNode;
  enableAnalytics: boolean;
  enableMonitoring: boolean;
  usePacer: boolean;
  initialThemeMode: ThemeMode;
  themeEnabled: boolean;
  themeNonce?: string;
}) {
  // Handle chunk load errors gracefully (common with version mismatches)
  useChunkErrorHandler();
  useSkeletonClock();

  useEffect(() => {
    if (!enableMonitoring) {
      return;
    }

    // Log startup info
    logger.group('Jovie App');
    logger.info('Booting client providers', {
      vercelEnv: process.env.VERCEL_ENV || 'local',
      nodeEnv: process.env.NODE_ENV,
    });
    logger.groupEnd();

    let cleanupWebVitals: (() => void) | undefined;
    let isUnmounted = false;

    // useEffect only runs on the client, so we can dispatch unconditionally.
    function dispatchWebVital(metric: unknown) {
      const event = new CustomEvent('web-vitals', { detail: metric });
      globalThis.dispatchEvent(event);
    }

    function handleWebVitalsReady(
      mod: typeof import('@/lib/monitoring/web-vitals')
    ) {
      const cleanup = mod.initWebVitals(dispatchWebVital);
      if (isUnmounted) {
        cleanup();
        return;
      }
      cleanupWebVitals = cleanup;
    }

    function handleMonitoringReady(
      mod: typeof import('@/lib/monitoring/client')
    ) {
      if (isUnmounted) return;
      mod.initAllMonitoring();
    }

    // Defer monitoring chunks past initial provider hydration so they do
    // not contend with main-thread work during first paint. Web Vitals
    // still captures FCP/LCP/CLS because the underlying PerformanceObserver
    // subscriptions use `{ buffered: true }` to replay early entries.
    const handle = setTimeout(() => {
      import('@/lib/monitoring/web-vitals')
        .then(handleWebVitalsReady)
        .catch(error => {
          logger.error('Failed to initialize Web Vitals:', error);
        });

      if (process.env.NODE_ENV === 'production') {
        import('@/lib/monitoring/client')
          .then(handleMonitoringReady)
          .catch(error => {
            logger.error('Failed to initialize monitoring:', error);
          });
      }
    }, BOOT_DEFERRED_WORK_DELAY_MS);

    return () => {
      isUnmounted = true;
      clearTimeout(handle);
      cleanupWebVitals?.();
    };
  }, [enableMonitoring]);

  const content = (
    <ThemeProvider
      attribute='class'
      nonce={themeNonce}
      forcedTheme={themeEnabled ? undefined : 'dark'}
      defaultTheme={themeEnabled ? initialThemeMode : 'dark'}
      enableSystem={themeEnabled}
      disableTransitionOnChange
      storageKey='jovie-theme'
    >
      <SearchKeyboardShortcut />
      <TooltipProvider>
        <LazyProviders enableAnalytics={enableAnalytics}>
          {children}
        </LazyProviders>
      </TooltipProvider>
    </ThemeProvider>
  );

  if (!usePacer) {
    return content;
  }

  return (
    <PacerProvider
      defaultOptions={{
        debouncer: { wait: PACER_TIMING.DEBOUNCE_MS },
        throttler: {
          wait: PACER_TIMING.THROTTLE_MS,
          leading: true,
          trailing: true,
        },
        rateLimiter: {
          limit: PACER_TIMING.DEFAULT_RATE_LIMIT,
          window: PACER_TIMING.RATE_LIMIT_WINDOW_MS,
          windowType: 'sliding',
        },
        queuer: {
          wait: PACER_TIMING.QUEUE_WAIT_MS,
        },
        batcher: {
          wait: PACER_TIMING.BATCH_WAIT_MS,
        },
      }}
    >
      {content}
    </PacerProvider>
  );
}

/**
 * Marketing route prefixes where Vercel Web Analytics is not mounted.
 *
 * The homepage ("/") and "/pricing" are deliberately absent: they are the top
 * of the signup funnel. When they were listed here, a visitor who landed on
 * either page sent no pageview at all, so Web Analytics showed the homepage
 * with a handful of visitors (only those who arrived via a client-side
 * navigation from another tracked page) while /artist-profiles showed
 * hundreds. The route-gate cases in CoreProviders.test.tsx guard this.
 */
const MARKETING_PREFIXES = [
  '/artist-notifications',
  '/blog',
  '/changelog',
  '/engagement-engine',
  '/investors',
  '/support',
  '/waitlist',
] as const;

const FULL_PROVIDER_PREFIXES = [
  '/app',
  '/account',
  '/billing',
  '/sso-callback',
  '/onboarding',
] as const;

type CoreProviderVariant = 'full' | 'homepage' | 'public';

function isElectronRuntime(): boolean {
  if (typeof document !== 'undefined') {
    if (document.documentElement.dataset.desktopRuntime === 'electron') {
      return true;
    }
  }

  if (typeof navigator !== 'undefined') {
    if (/JovieDesktop\//.test(navigator.userAgent)) {
      return true;
    }
  }

  if (typeof window !== 'undefined') {
    return (
      new URLSearchParams(window.location.search).get('runtime') === 'electron'
    );
  }

  return false;
}

export function getCoreProviderVariant(pathname: string): CoreProviderVariant {
  if (pathname === '/') {
    return 'homepage';
  }

  return FULL_PROVIDER_PREFIXES.some(prefix => pathname.startsWith(prefix))
    ? 'full'
    : 'public';
}

export function isThemeEnabledRoute(pathname: string): boolean {
  return isThemeRoute(pathname);
}

export function CoreProviders({
  children,
  initialThemeMode = 'dark',
  themeNonce,
}: CoreProvidersProps) {
  const pathname = usePublicPathname() ?? '';
  const variant = useMemo(() => getCoreProviderVariant(pathname), [pathname]);
  const themeEnabled = useMemo(() => isThemeEnabledRoute(pathname), [pathname]);
  const isHomepageVariant = variant === 'homepage';
  const isPublicVariant = variant === 'public';
  const isTestRuntime = env.IS_TEST || env.IS_E2E;
  const isElectronRuntimeApp = isElectronRuntime();
  const enableAnalytics = useMemo(
    () =>
      !isTestRuntime &&
      !isElectronRuntimeApp &&
      !MARKETING_PREFIXES.some(prefix => pathname.startsWith(prefix)),
    [isElectronRuntimeApp, isTestRuntime, pathname]
  );

  // The homepage historically bypassed client providers for its dark-only
  // shell. It now opts into the shared theme policy so the footer preference
  // control can resolve system/light/dark on the declared marketing surface.
  // Other public routes keep their existing provider boundaries.
  // With theme switching off (production), the homepage skips the provider
  // tree, so it mounts Web Analytics itself; otherwise no homepage landing
  // would ever be counted.
  if (isHomepageVariant && !themeEnabled) {
    return (
      <>
        {children}
        {enableAnalytics ? <DeferredAnalytics /> : null}
      </>
    );
  }

  const providers = (
    <NuqsProvider>
      <QueryProvider>
        <CoreProvidersInner
          enableAnalytics={enableAnalytics}
          enableMonitoring={
            !isPublicVariant && !isTestRuntime && !isHomepageVariant
          }
          initialThemeMode={initialThemeMode}
          themeNonce={themeNonce}
          themeEnabled={themeEnabled}
          usePacer={!isPublicVariant && !isHomepageVariant}
        >
          {children}
        </CoreProvidersInner>
      </QueryProvider>
    </NuqsProvider>
  );

  if (isPublicVariant || isTestRuntime) {
    return providers;
  }

  return <React.StrictMode>{providers}</React.StrictMode>;
}

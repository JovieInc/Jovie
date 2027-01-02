'use client';

import { useLayoutEffect } from 'react';
import { LISTEN_COOKIE } from '@/constants/app';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import {
  localizeProviderUrl,
  readVisitorCountryCookie,
} from '@/lib/discography/storefront';
import type { ProviderKey } from '@/lib/discography/types';
import { holdForAlerts } from '@/lib/notifications/alerts-first';
import {
  type SmartLinkTracking,
  trackSmartLinkTap,
} from '@/lib/tracking/smart-link-tap';
import {
  appendUTMParamsToUrl,
  resolveSmartLinkOutboundUtmParams,
} from '@/lib/utm';

interface PreferredDspRedirectProps {
  /** Provider links available for this content, used to validate the preference */
  readonly providerLinks: ReadonlyArray<{ providerId: string; url: string }>;
  /** Artist handle for analytics tracking */
  readonly artistHandle: string | null;
  /** Tracking context for analytics */
  readonly tracking?: SmartLinkTracking;
  /** Set only where Get Alerts is on the page: see it once before skipping. */
  readonly alertsArtistId?: string | null;
  /** While returning visits are being counted (returning-fan.server.ts). */
  readonly countVisit?: boolean;
}

/**
 * Session-scoped flag marking that this SmartLink already consumed its
 * one-shot automatic redirect. Deliberate revisits (in-app nav, browser Back,
 * reloads within the tab session) render the page instead of looping back to
 * the DSP. Keyed by pathname so release and track SmartLinks are independent.
 */
function autoRedirectStorageKey(pathname: string): string {
  return `jovie:smartlink:auto-redirected:${pathname}`;
}

function readSessionFlag(key: string): boolean {
  try {
    return globalThis.sessionStorage?.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeSessionFlag(key: string): void {
  try {
    globalThis.sessionStorage?.setItem(key, '1');
  } catch {
    // Storage unavailable (private mode, quota) — redirect still fires once.
  }
}

/**
 * True when this page load is a history traversal (Back/Forward) or a BFCache
 * restore. Returning to the SmartLink is explicit evidence the user wants the
 * Jovie surface, so inferred redirect intent must not fire again.
 */
function isHistoryTraversal(): boolean {
  try {
    const entry = globalThis.performance?.getEntriesByType?.(
      'navigation'
    )?.[0] as PerformanceNavigationTiming | undefined;
    if (entry?.type === 'back_forward') return true;
  } catch {
    // Performance API unavailable — fall through to the session flag.
  }
  return false;
}

function readListenCookie(): string | undefined {
  const cookieEntry = document.cookie
    .split(';')
    .find(cookie => cookie.trim().startsWith(`${LISTEN_COOKIE}=`));
  return cookieEntry
    ? cookieEntry.slice(cookieEntry.indexOf('=') + 1).trim()
    : undefined;
}

/**
 * Client component that reads the user's preferred DSP from the cookie
 * and redirects to that provider if available. This runs on the client
 * to preserve ISR caching on the server page.
 *
 * Preference is durable (cookie); inferred redirect intent is not. An
 * automatic redirect fires at most once per SmartLink per tab session and is
 * suppressed entirely on history traversals, so browser Back always renders
 * the page. Explicit `?dsp=` taps are user intent and always redirect.
 *
 * A fan never offered Get Alerts by this artist sees the page once first, with
 * their service already picked, then skips from the next visit on.
 *
 * Hop runs in `useLayoutEffect` (before paint) with a fire-and-forget beacon
 * so preferred-DSP fans never wait on `/api/track` or see a blank pre-hop
 * beat. Never await tracking on this path.
 *
 * Craft lock: this hop is the speed path for remembered preference / `?dsp=`.
 * It does not replace the DSP dial (`MusicServiceDial` / `ActionDial`). First
 * visits, Back, same-session revisits, and `noredirect=1` still render the
 * dial on the smartlink page — never a button wall.
 */
export function PreferredDspRedirect({
  providerLinks,
  artistHandle,
  tracking,
  alertsArtistId = null,
  countVisit = false,
}: PreferredDspRedirectProps) {
  useLayoutEffect(() => {
    const searchParams = new URLSearchParams(globalThis.location.search);
    const explicitProvider = searchParams.get('dsp');
    const shouldSkipPreferredRedirect = searchParams.get('noredirect') === '1';

    const cookieValue = readListenCookie();

    const providerKey = (explicitProvider ??
      (shouldSkipPreferredRedirect ? null : cookieValue)) as ProviderKey | null;
    if (!providerKey) return;

    // Validate the provider exists in our config and is available for this content
    if (!PROVIDER_CONFIG[providerKey]) return;

    const matchingLink = providerLinks.find(
      link => link.providerId === providerKey
    );
    if (!matchingLink?.url) return;

    const isAutomaticRedirect = !explicitProvider;
    if (isAutomaticRedirect) {
      const storageKey = autoRedirectStorageKey(globalThis.location.pathname);
      if (isHistoryTraversal() || readSessionFlag(storageKey)) return;
      if (alertsArtistId && holdForAlerts(alertsArtistId, countVisit)) return;
      writeSessionFlag(storageKey);
    }

    // Beacon first (survives unload), then hop — never await the collector.
    trackSmartLinkTap(
      artistHandle,
      tracking,
      providerKey,
      explicitProvider ? 'redirect' : 'preferred_dsp',
      searchParams
    );

    // Same attribution as an explicit provider tap on the rendered page.
    globalThis.location.replace(
      appendUTMParamsToUrl(
        localizeProviderUrl(
          providerKey,
          matchingLink.url,
          readVisitorCountryCookie()
        ),
        resolveSmartLinkOutboundUtmParams(searchParams)
      )
    );
  }, [alertsArtistId, artistHandle, countVisit, providerLinks, tracking]);

  return null;
}

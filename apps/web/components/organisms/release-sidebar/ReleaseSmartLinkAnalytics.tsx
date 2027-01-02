'use client';

import { CommonDropdown, IconButton } from '@jovie/ui';
import { Share2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from '@/components/feedback';
import {
  DrawerAnalyticsSummaryCard,
  ShareableLinkRow,
} from '@/components/molecules/drawer';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import { BASE_URL, PUBLIC_DISPLAY_HOST } from '@/constants/domains';
import { copyReleaseLink } from '@/features/dashboard/organisms/releases/release-actions';
import { copyToClipboard } from '@/hooks/useClipboard';
import {
  displayReading,
  measuredValue,
  screenPair,
} from '@/lib/analytics/invariants';
import {
  TEST_AUTH_BYPASS_MODE,
  TEST_MODE_COOKIE,
  TEST_MODE_HEADER,
  TEST_USER_ID_COOKIE,
  TEST_USER_ID_HEADER,
} from '@/lib/auth/test-mode-constants';
import { PROVIDER_LABELS } from '@/lib/discography/provider-labels';
import { env } from '@/lib/env-client';
import { buildTrackedShareDropdownItems } from '@/lib/share/tracked-sources';
import { formatShortDateUTC, formatTimeAgo } from '@/lib/utils/date-formatting';
import { buildUTMContext } from '@/lib/utm';
import type { Release, ReleaseSidebarAnalytics } from './types';

function readCookieValue(cookieName: string): string | null {
  if (typeof document === 'undefined') {
    return null;
  }

  const cookie = document.cookie
    .split(';')
    .map(entry => entry.trim())
    .find(entry => entry.startsWith(`${cookieName}=`));

  if (!cookie) {
    return null;
  }

  return decodeURIComponent(cookie.slice(cookieName.length + 1));
}

function getTestBypassHeaders(): Record<string, string> | undefined {
  const isDemoBypassEnabled =
    env.NEXT_PUBLIC_E2E_MODE === '1' || env.NEXT_PUBLIC_DEMO_RECORDING === '1';

  if (!isDemoBypassEnabled) {
    return undefined;
  }

  const mode = readCookieValue(TEST_MODE_COOKIE);
  const userId = readCookieValue(TEST_USER_ID_COOKIE);

  if (mode !== TEST_AUTH_BYPASS_MODE || !userId) {
    return undefined;
  }

  return {
    [TEST_MODE_HEADER]: mode,
    [TEST_USER_ID_HEADER]: userId,
  };
}

async function fetchReleaseAnalytics(
  releaseId: string,
  signal?: AbortSignal
): Promise<ReleaseSidebarAnalytics> {
  const testBypassHeaders = getTestBypassHeaders();
  const res = await fetch(
    `/api/dashboard/releases/${encodeURIComponent(releaseId)}/analytics`,
    {
      cache: 'no-store',
      credentials: 'include',
      headers: testBypassHeaders,
      signal,
    }
  );

  if (!res.ok) {
    throw new Error('Failed to load release analytics');
  }

  return res.json() as Promise<ReleaseSidebarAnalytics>;
}

const numberFormatter = new Intl.NumberFormat();

interface ReleaseSmartLinkAnalyticsProps {
  readonly isExample?: boolean;
  readonly release: Release;
  readonly analyticsOverride?: ReleaseSidebarAnalytics | null;
  readonly artistName?: string | null;
  readonly variant?: 'card' | 'flat';
}

function getReleaseAnalyticsState({
  isLoading,
  hasError,
  data,
}: {
  readonly isLoading: boolean;
  readonly hasError: boolean;
  readonly data: ReleaseSidebarAnalytics | null;
}) {
  const isInitialLoading = isLoading && !data;

  if (isInitialLoading) {
    return 'loading' as const;
  }

  if (hasError) {
    return 'error' as const;
  }

  return 'ready' as const;
}

function ReleaseSmartLinkControl({
  release,
  artistName,
  helperText,
  isExample,
}: {
  readonly isExample: boolean;
  readonly release: Release;
  readonly artistName?: string | null;
  readonly helperText?: string;
}) {
  const smartLinkUrl = `${BASE_URL}${release.smartLinkPath}`;
  const smartLinkLabel = isExample
    ? PUBLIC_DISPLAY_HOST + release.smartLinkPath
    : smartLinkUrl.replace(/^https?:\/\//u, '');
  const shareItems = useMemo(() => {
    if (!release.isPublicLink || /[?#]/.test(release.smartLinkPath)) return [];
    const items = buildTrackedShareDropdownItems({
      baseUrl: smartLinkUrl,
      context: buildUTMContext({
        smartLinkUrl,
        releaseSlug: release.slug,
        releaseTitle: release.title,
        artistName: artistName ?? release.artistNames?.[0],
        releaseDate: release.releaseDate,
      }),
      onCopy: async (url, _label) => {
        const copied = await copyToClipboard(url);
        if (copied) {
          toast.success('Tracked link copied');
          return;
        }

        toast.error('Failed to copy link');
      },
    });

    if (items.length === 1 && items[0]?.type === 'submenu') {
      return items[0].items;
    }

    return items;
  }, [
    artistName,
    release.isPublicLink,
    release.smartLinkPath,
    release.artistNames,
    release.releaseDate,
    release.slug,
    release.title,
    smartLinkUrl,
  ]);

  return (
    <div className='space-y-1.5'>
      <div
        className='flex items-center gap-1.5'
        data-testid='release-smart-link-control'
      >
        <ShareableLinkRow
          url={isExample ? `https://${smartLinkLabel}` : smartLinkUrl}
          displayValue={smartLinkLabel}
          density='rail'
          className='min-w-0 flex-1 border-0'
          valueClassName='font-sans'
          copyButtonTitle='Copy smart link'
          onCopy={() => copyReleaseLink(release)}
          onCopySuccess={() => toast.success('Smart link copied')}
          onCopyError={() => toast.error('Failed to copy link')}
          onOpen={() => {
            globalThis.open(smartLinkUrl, '_blank', 'noopener,noreferrer');
          }}
        />
        {shareItems.length > 0 && (
          <CommonDropdown
            variant='dropdown'
            align='end'
            items={shareItems}
            trigger={
              <IconButton
                size='sm'
                variant='inline'
                fade='visible'
                title='Share smart link'
                aria-label='Share Smart Link'
              >
                <Share2 className='h-3 w-3 text-tertiary-token' />
              </IconButton>
            }
          />
        )}
      </div>
      {helperText ? (
        <p className='text-3xs leading-3.5 text-tertiary-token'>{helperText}</p>
      ) : null}
    </div>
  );
}

export function ReleaseSmartLinkAnalytics({
  release,
  analyticsOverride,
  artistName,
  isExample = false,
  variant = 'card',
}: ReleaseSmartLinkAnalyticsProps) {
  const [data, setData] = useState<ReleaseSidebarAnalytics | null>(
    analyticsOverride ?? null
  );
  const [hasHydrated, setHasHydrated] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [hasError, setHasError] = useState(false);

  // formatTimeAgo depends on the wall clock, so it can only run after
  // hydration: prerendered pages bake server HTML at build time, and the
  // first client render must match it byte for byte or React fails
  // hydration (#418) whenever the server and client clocks disagree
  // (pinned-clock screenshot captures, cached static HTML). Render the
  // timezone-pinned absolute date until mount, then upgrade to relative.
  useEffect(() => {
    setHasHydrated(true);
  }, []);

  useEffect(() => {
    if (analyticsOverride) {
      setData(analyticsOverride);
      setIsLoading(false);
      setIsSwitching(false);
      setHasError(false);
      return;
    }

    const controller = new AbortController();
    setIsLoading(prev => (data === null ? true : prev));
    setIsSwitching(data !== null);
    setHasError(false);

    fetchReleaseAnalytics(release.id, controller.signal)
      .then(response => {
        if (!controller.signal.aborted) setData(response);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setHasError(true);
        setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsSwitching(false);
        }
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- data ref is intentionally stale to detect first-load vs switch
  }, [release.id, analyticsOverride]);

  const [all, week] = screenPair('library', {
    totalClicks: displayReading(data?.totalClicks, isLoading),
    last7DaysClicks: displayReading(data?.last7DaysClicks, isLoading),
  });
  const totalClicks = measuredValue(all);
  const last7DaysClicks = measuredValue(week);
  const lastClickAt = data?.lastClickAt ?? null;
  const topProvider = data?.providerClicks?.[0] ?? null;
  const topProviderLabel = topProvider
    ? (PROVIDER_LABELS[topProvider.provider] ?? topProvider.provider)
    : null;

  const incomplete =
    totalClicks === undefined ||
    last7DaysClicks === undefined ||
    last7DaysClicks > totalClicks;
  const state = getReleaseAnalyticsState({
    isLoading,
    hasError: hasError || incomplete,
    data,
  });
  const hasClicks = !incomplete && totalClicks > 0;

  // A zero never earns a big number: a quiet week drops out (JOV-17993).
  const metrics = hasClicks
    ? [
        ...(last7DaysClicks > 0
          ? [
              {
                id: 'week-clicks',
                label: 'Clicks This Week',
                value: numberFormatter.format(last7DaysClicks),
                hint: lastClickAt
                  ? `Last click ${
                      hasHydrated
                        ? formatTimeAgo(lastClickAt)
                        : formatShortDateUTC(lastClickAt)
                    }`
                  : 'Last 7 days',
              },
            ]
          : []),
        {
          id: 'top-source',
          label: 'Top Source',
          value: topProviderLabel ?? '—',
          hint: `${numberFormatter.format(totalClicks)} clicks all time`,
        },
      ]
    : [];

  return (
    <DrawerAnalyticsSummaryCard
      metrics={metrics}
      state={state}
      dimmed={isSwitching}
      emptyMessage='No clicks yet. Share your smart link to start tracking where fans listen.'
      errorMessage='Analytics unavailable'
      testId='release-smart-link-analytics'
      variant={variant}
      stableLayout
      reserveFooterSlot
      metricSlotCount={metrics.length === 1 ? 1 : 2}
      footer={
        release.visitorBlocker ? (
          <VisitorNotice blocker={release.visitorBlocker} />
        ) : release.smartLinkPath ? (
          <ReleaseSmartLinkControl
            isExample={isExample}
            release={release}
            artistName={artistName}
          />
        ) : undefined
      }
    />
  );
}

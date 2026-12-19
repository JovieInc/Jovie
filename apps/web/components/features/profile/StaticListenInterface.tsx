'use client';

import React, { useMemo, useState } from 'react';
import { DSP_LOGO_CONFIG, DspServiceIcon } from '@/components/atoms/DspLogo';
import {
  AUDIENCE_SPOTIFY_PREFERRED_COOKIE,
  COUNTRY_CODE_COOKIE,
  LISTEN_COOKIE,
} from '@/constants/app';
import { ActionDial } from '@/features/release/ActionDial';
import { track } from '@/lib/analytics';
import { getDSPDeepLinkConfig, openDeepLink } from '@/lib/deep-links';
import {
  type AvailableDSP,
  getAvailableDSPs,
  sortDSPsForDevice,
} from '@/lib/dsp';
import { useAppFlag } from '@/lib/flags/client';
import { cn, detectPlatformFromUA } from '@/lib/utils';
import { Artist } from '@/types/db';
import type { ProfileRenderMode } from './contracts';

interface StaticListenInterfaceProps {
  readonly artist: Artist;
  readonly handle: string;
  readonly dspsOverride?: AvailableDSP[];
  readonly enableDynamicEngagement?: boolean;
  readonly renderMode?: ProfileRenderMode;
  readonly containerWidth?: 'compact' | 'full';
  readonly emptyStateClassName?: string;
  readonly helpTextClassName?: string;
  readonly hideHelpText?: boolean;
}

/**
 * Shared profile streaming selector and deep-link handoff.
 */
export const StaticListenInterface = React.memo(function StaticListenInterface({
  artist,
  handle,
  dspsOverride,
  enableDynamicEngagement = false,
  renderMode = 'interactive',
  containerWidth = 'compact',
  emptyStateClassName,
  helpTextClassName,
  hideHelpText = false,
}: StaticListenInterfaceProps) {
  const enableDevicePriority = useAppFlag('IOS_APPLE_MUSIC_PRIORITY');

  const dsps = useMemo(() => {
    const countryCode =
      typeof document === 'undefined'
        ? null
        : document.cookie
            .split(';')
            .find(cookie => cookie.trim().startsWith(`${COUNTRY_CODE_COOKIE}=`))
            ?.split('=')[1];

    const baseDSPs = dspsOverride ?? getAvailableDSPs(artist);
    const userAgent =
      typeof navigator === 'undefined' ? undefined : navigator.userAgent;
    const detectedPlatform = detectPlatformFromUA(userAgent);
    const platform =
      detectedPlatform === 'ios' || detectedPlatform === 'android'
        ? detectedPlatform
        : 'desktop';

    return sortDSPsForDevice([...baseDSPs], {
      countryCode: countryCode ?? null,
      platform,
      enableDevicePriority,
    });
  }, [artist, dspsOverride, enableDevicePriority]);
  const options = useMemo(
    () =>
      dsps.map(dsp => ({
        id: dsp.key,
        label: dsp.name,
        icon: DSP_LOGO_CONFIG[dsp.key]?.iconPath ? (
          <DspServiceIcon provider={dsp.key} />
        ) : undefined,
      })),
    [dsps]
  );
  const [selectedDSP, setSelectedDSP] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const isPreview = renderMode === 'preview';

  const activateDSP = async (id: string) => {
    if (isPreview || isLoading) return;
    const dsp = dsps.find(candidate => candidate.key === id);
    if (!dsp) return;

    setIsLoading(true);

    try {
      // Save preference
      document.cookie = `${LISTEN_COOKIE}=${dsp.key}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;

      if (enableDynamicEngagement && dsp.key === 'spotify') {
        document.cookie = `${AUDIENCE_SPOTIFY_PREFERRED_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
      }
      try {
        localStorage.setItem(LISTEN_COOKIE, dsp.key);
      } catch (error) {
        console.error(
          '[StaticListenInterface] Failed to set localStorage:',
          error
        );
      }

      // Track click (non-blocking)
      try {
        track('listen_click', {
          handle,
          artist_id: artist.id,
          profile_id: artist.id,
          profile_slug: artist.handle,
          current_route_tab: 'music',
          cta_location: 'listen_provider_row',
          linkType: 'listen',
          platform: dsp.key,
        });
      } catch (error) {
        console.error('[StaticListenInterface] Failed to track click:', error);
      }

      const deepLinkConfig = getDSPDeepLinkConfig(dsp.key);
      if (deepLinkConfig) {
        try {
          await openDeepLink(dsp.url, deepLinkConfig);
        } catch (error) {
          console.debug('Deep link failed, using fallback:', error);
          globalThis.open(dsp.url, '_blank', 'noopener,noreferrer');
        }
      } else {
        globalThis.open(dsp.url, '_blank', 'noopener,noreferrer');
      }
    } catch (error) {
      console.error('Failed to handle DSP click:', error);
    } finally {
      setTimeout(() => setIsLoading(false), 1000);
    }
  };

  return (
    <div className={cn('w-full', containerWidth === 'compact' && 'max-w-sm')}>
      {dsps.length === 0 ? (
        <div
          className={cn(
            'rounded-2xl border border-subtle bg-surface-1 p-5 text-center shadow-sm',
            emptyStateClassName
          )}
        >
          <p className='text-pretty text-sm text-secondary-token'>
            Streaming links aren’t available for this profile yet.
          </p>
        </div>
      ) : (
        <div inert={isPreview}>
          <ActionDial
            layout='picker'
            options={options}
            selectedId={selectedDSP ?? dsps[0].key}
            onSelect={setSelectedDSP}
            onActivate={id => void activateDSP(id)}
            actionLabel={isLoading ? 'Opening…' : 'Listen'}
            groupLabel='Streaming services'
            disabled={isPreview || isLoading}
          />
        </div>
      )}

      {/* Help text */}
      {hideHelpText ? null : (
        <div className={cn('mt-6 text-center', helpTextClassName)}>
          <p className='text-xs text-tertiary-token'>
            Your preferred app opens first next time.
          </p>
        </div>
      )}
    </div>
  );
});

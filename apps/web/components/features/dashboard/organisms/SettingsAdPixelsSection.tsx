'use client';

import { Button } from '@jovie/ui';
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { PixelsSectionSkeleton } from '@/components/molecules/SettingsLoadingSkeleton';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { useSaveStatus } from '@/features/dashboard/hooks/useSaveStatus';
import { SettingsErrorState } from '@/features/dashboard/molecules/SettingsErrorState';
import { SettingsStatusPill } from '@/features/dashboard/molecules/SettingsStatusPill';
import { SettingsToggleRow } from '@/features/dashboard/molecules/SettingsToggleRow';
import {
  usePixelHealthQuery,
  usePixelSettingsMutation,
  usePixelSettingsQuery,
} from '@/lib/queries';
import { PlatformSection } from './SettingsAdPixelsPlatforms';
import {
  resolveAdPixelsSectionPhase,
  useSettingsAdPixelsAccess,
} from './useSettingsAdPixelsAccess';

const SETTINGS_BUTTON_CLASS = 'w-full sm:w-auto';

// Token placeholder shown when a token is configured but not revealed
const TOKEN_PLACEHOLDER = '••••••••';
const PIXEL_TRACKING_DESCRIPTION =
  'Integrate Facebook, Google, and TikTok conversion tracking pixels.'; // ui-casing-allow: product names
const PIXEL_ENABLE_DESCRIPTION =
  'Route fan actions to your Facebook, Google, and TikTok pixels for conversion tracking.'; // ui-casing-allow: product names
const FACEBOOK_PIXEL_DESCRIPTION =
  'Track profile views and link clicks in Meta Ads Manager.'; // ui-casing-allow: product names

function PixelTrackingPanel({
  bodyClassName = 'px-4 py-4 sm:px-5',
  children,
}: {
  readonly bodyClassName?: string;
  readonly children: ReactNode;
}) {
  return (
    <SettingsPanel
      title='Pixel tracking'
      description={PIXEL_TRACKING_DESCRIPTION}
      bodyClassName={bodyClassName}
    >
      {children}
    </SettingsPanel>
  );
}

export interface SettingsAdPixelsSectionProps {
  readonly isPro?: boolean;
}

export function SettingsAdPixelsSection({
  isPro: isProOverride,
}: SettingsAdPixelsSectionProps = {}) {
  const {
    canAccess,
    pixelsQueryEnabled,
    isPlanLoading,
    isPlanError,
    refetchBilling,
  } = useSettingsAdPixelsAccess(isProOverride);

  const { mutateAsync: savePixels, isPending: isPixelSaving } =
    usePixelSettingsMutation();
  const {
    status: saveStatus,
    markSaving,
    markSuccess,
    markError,
    resetStatus,
  } = useSaveStatus();

  const {
    data: existingSettings,
    isPending: isPixelsPending,
    isError: isPixelsError,
    error: pixelsError,
    refetch,
    isFetched: pixelsFetched,
  } = usePixelSettingsQuery({ enabled: pixelsQueryEnabled });

  const { data: healthData } = usePixelHealthQuery({
    enabled: pixelsQueryEnabled,
  });

  const [pixelData, setPixelData] = useState({
    facebookPixelId: '',
    facebookAccessToken: '',
    googleMeasurementId: '',
    googleApiSecret: '',
    tiktokPixelId: '',
    tiktokAccessToken: '',
    enabled: true,
  });

  // Track whether tokens have been modified (to know whether to send them)
  const [tokenModified, setTokenModified] = useState({
    facebook: false,
    google: false,
    tiktok: false,
  });

  const baselineValues = useMemo(
    () => ({
      facebookPixelId: existingSettings?.pixels?.facebookPixelId ?? '',
      googleMeasurementId: existingSettings?.pixels?.googleMeasurementId ?? '',
      tiktokPixelId: existingSettings?.pixels?.tiktokPixelId ?? '',
      enabled: existingSettings?.pixels?.enabled ?? true,
    }),
    [existingSettings]
  );

  const hasUnsavedChanges =
    pixelData.facebookPixelId !== baselineValues.facebookPixelId ||
    pixelData.googleMeasurementId !== baselineValues.googleMeasurementId ||
    pixelData.tiktokPixelId !== baselineValues.tiktokPixelId ||
    pixelData.enabled !== baselineValues.enabled ||
    tokenModified.facebook ||
    tokenModified.google ||
    tokenModified.tiktok;

  // Populate form with existing settings when fetched
  useEffect(() => {
    if (!pixelsQueryEnabled) return;
    if (existingSettings?.pixels) {
      setPixelData(prev => ({
        ...prev,
        facebookPixelId: existingSettings.pixels.facebookPixelId ?? '',
        googleMeasurementId: existingSettings.pixels.googleMeasurementId ?? '',
        tiktokPixelId: existingSettings.pixels.tiktokPixelId ?? '',
        enabled: existingSettings.pixels.enabled ?? true,
        // Show placeholder for configured tokens (actual values not returned by API)
        facebookAccessToken: existingSettings.hasTokens?.facebook
          ? TOKEN_PLACEHOLDER
          : '',
        googleApiSecret: existingSettings.hasTokens?.google
          ? TOKEN_PLACEHOLDER
          : '',
        tiktokAccessToken: existingSettings.hasTokens?.tiktok
          ? TOKEN_PLACEHOLDER
          : '',
      }));
      // Reset token modified flags when settings are loaded
      setTokenModified({ facebook: false, google: false, tiktok: false });
      resetStatus();
    }
  }, [existingSettings, pixelsQueryEnabled, resetStatus]);

  const handleInputChange = (field: string, value: string | boolean) => {
    setPixelData(prev => ({ ...prev, [field]: value }));
    resetStatus();
    // Track when token fields are modified
    if (field === 'facebookAccessToken') {
      setTokenModified(prev => ({ ...prev, facebook: true }));
    } else if (field === 'googleApiSecret') {
      setTokenModified(prev => ({ ...prev, google: true }));
    } else if (field === 'tiktokAccessToken') {
      setTokenModified(prev => ({ ...prev, tiktok: true }));
    }
  };

  const handlePixelSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!hasUnsavedChanges) return;

      // Only send token values if they were actually modified
      const getTokenIfModified = (
        tokenValue: string,
        platform: keyof typeof tokenModified
      ): string => {
        if (!tokenModified[platform] || tokenValue === TOKEN_PLACEHOLDER) {
          return '';
        }
        return tokenValue;
      };

      try {
        markSaving();
        await savePixels({
          facebookPixelId: pixelData.facebookPixelId,
          facebookAccessToken: getTokenIfModified(
            pixelData.facebookAccessToken,
            'facebook'
          ),
          googleMeasurementId: pixelData.googleMeasurementId,
          googleApiSecret: getTokenIfModified(
            pixelData.googleApiSecret,
            'google'
          ),
          tiktokPixelId: pixelData.tiktokPixelId,
          tiktokAccessToken: getTokenIfModified(
            pixelData.tiktokAccessToken,
            'tiktok'
          ),
          enabled: pixelData.enabled,
        });
        markSuccess();
        setTokenModified({ facebook: false, google: false, tiktok: false });
      } catch {
        markError('Failed to save. Try again.');
      }
    },
    [
      hasUnsavedChanges,
      markError,
      markSaving,
      markSuccess,
      pixelData,
      savePixels,
      tokenModified,
    ]
  );

  const gatedPanel = (
    <PixelTrackingPanel>
      <SettingsToggleRow
        gated
        title='Enable pixel tracking'
        description={PIXEL_ENABLE_DESCRIPTION}
        gateFeatureContext='Pixel tracking'
      />
    </PixelTrackingPanel>
  );

  const phase = resolveAdPixelsSectionPhase({
    pixelsQueryEnabled,
    isPlanLoading,
    isPlanError,
    isPixelsPending,
    pixelsFetched,
    isPixelsError,
    pixelsError,
    canAccess,
  });

  if (phase === 'gated') {
    return gatedPanel;
  }

  if (phase === 'plan-error') {
    return (
      <SettingsErrorState
        message='Failed to load your plan. Refresh to load pixel settings.'
        onRetry={() => void refetchBilling()}
      />
    );
  }

  if (phase === 'loading') {
    return (
      <PixelTrackingPanel>
        <PixelsSectionSkeleton />
      </PixelTrackingPanel>
    );
  }

  if (phase === 'pixels-error') {
    return (
      <SettingsErrorState
        message='Failed to load pixel settings.'
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <form onSubmit={handlePixelSubmit} className='space-y-4'>
      <PixelTrackingPanel bodyClassName='space-y-5 px-4 py-4 sm:px-5'>
        <SettingsToggleRow
          title='Enable pixel tracking'
          description={PIXEL_ENABLE_DESCRIPTION}
          checked={pixelData.enabled}
          onCheckedChange={checked => handleInputChange('enabled', checked)}
          ariaLabel='Enable pixel tracking'
        />

        <p className='text-app leading-[18px] text-secondary-token'>
          Configure each retargeting destination independently.
        </p>

        {healthData && healthData.aggregate.totalEventsThisWeek > 0 && (
          <p className='text-app font-caption leading-[18px] text-primary-token'>
            {healthData.aggregate.totalEventsThisWeek.toLocaleString()} events
            forwarded this week &middot;{' '}
            {healthData.aggregate.overallSuccessRate}% success rate
          </p>
        )}

        <PlatformSection
          platform='Facebook Conversions API'
          platformKey='facebook'
          description={FACEBOOK_PIXEL_DESCRIPTION}
          pixelIdLabel='Pixel ID'
          pixelIdPlaceholder='1234567890123456'
          pixelIdName='facebookPixelId'
          pixelIdValue={pixelData.facebookPixelId}
          tokenLabel='Access Token'
          tokenPlaceholder='EAAxxxxxxx...'
          tokenName='facebookAccessToken'
          tokenValue={pixelData.facebookAccessToken}
          helpUrl='https://www.facebook.com/business/help/952192354843755'
          helpText='Get credentials'
          isConfigured={
            !!(
              existingSettings?.pixels?.facebookPixelId &&
              existingSettings?.hasTokens?.facebook
            )
          }
          health={healthData?.platforms.facebook}
          onPixelIdChange={value => handleInputChange('facebookPixelId', value)}
          onTokenChange={value =>
            handleInputChange('facebookAccessToken', value)
          }
        />

        <PlatformSection
          platform='Google Analytics 4 (Measurement Protocol)'
          platformKey='google'
          description='Send conversion events directly to your GA4 property.'
          pixelIdLabel='Measurement ID'
          pixelIdPlaceholder='G-XXXXXXXXXX'
          pixelIdName='googleMeasurementId'
          pixelIdValue={pixelData.googleMeasurementId}
          tokenLabel='API Secret'
          tokenPlaceholder='xxxxxxxxxx'
          tokenName='googleApiSecret'
          tokenValue={pixelData.googleApiSecret}
          helpUrl='https://developers.google.com/analytics/devguides/collection/protocol/ga4'
          helpText='Get credentials'
          isConfigured={
            !!(
              existingSettings?.pixels?.googleMeasurementId &&
              existingSettings?.hasTokens?.google
            )
          }
          health={healthData?.platforms.google}
          onPixelIdChange={value =>
            handleInputChange('googleMeasurementId', value)
          }
          onTokenChange={value => handleInputChange('googleApiSecret', value)}
        />

        <PlatformSection
          platform='TikTok Events API'
          platformKey='tiktok'
          description='Measure profile engagement and optimize TikTok campaigns.'
          pixelIdLabel='Pixel Code'
          pixelIdPlaceholder='CXXXXXXXXXX'
          pixelIdName='tiktokPixelId'
          pixelIdValue={pixelData.tiktokPixelId}
          tokenLabel='Access Token'
          tokenPlaceholder='xxxxxxxxxx'
          tokenName='tiktokAccessToken'
          tokenValue={pixelData.tiktokAccessToken}
          helpUrl='https://ads.tiktok.com/marketing_api/docs?id=1771101027431425'
          helpText='Get credentials'
          isConfigured={
            !!(
              existingSettings?.pixels?.tiktokPixelId &&
              existingSettings?.hasTokens?.tiktok
            )
          }
          health={healthData?.platforms.tiktok}
          onPixelIdChange={value => handleInputChange('tiktokPixelId', value)}
          onTokenChange={value => handleInputChange('tiktokAccessToken', value)}
        />

        <p className='text-xs leading-relaxed text-secondary-token'>
          Events are sent server-side for better accuracy. No third-party
          JavaScript is injected on your profile, and credentials are encrypted.
        </p>
      </PixelTrackingPanel>

      <div className='flex items-center justify-end gap-3 pt-2'>
        <SettingsStatusPill status={saveStatus} />
        <Button
          type='submit'
          loading={isPixelSaving || undefined}
          disabled={isPixelSaving || !hasUnsavedChanges}
          className={SETTINGS_BUTTON_CLASS}
        >
          Save Pixel Settings
        </Button>
      </div>
    </form>
  );
}

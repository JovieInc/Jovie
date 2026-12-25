'use client';
// @coverage-via apps/web/components/features/demo/DemoShowcaseSurface.lazy.test.tsx

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  primaryProviderKeys,
  providerConfig,
} from '@/app/app/(shell)/dashboard/releases/config';
import { OnboardingExperienceShell } from '@/components/features/onboarding/OnboardingExperienceShell';
import { AppShellContentPanel } from '@/components/organisms/AppShellContentPanel';
import { makeAudienceOverview } from '@/features/dashboard/audience/AudienceOverview.fixtures';
import { DashboardPay } from '@/features/dashboard/dashboard-pay';
import { InsightsPanelView } from '@/features/dashboard/insights/InsightsPanel';
import { DashboardAudienceClient } from '@/features/dashboard/organisms/DashboardAudienceClient';
import { EarningsTab } from '@/features/dashboard/organisms/EarningsTab';
import { GroupedLinksManager } from '@/features/dashboard/organisms/GroupedLinksManager';
import { convertDbLinkToDetected } from '@/features/dashboard/organisms/links/utils/link-transformers';
import { OnboardingDspStep } from '@/features/dashboard/organisms/onboarding/OnboardingDspStep';
import { OnboardingHandleStep } from '@/features/dashboard/organisms/onboarding/OnboardingHandleStep';
import { OnboardingProfileReviewStep } from '@/features/dashboard/organisms/onboarding/OnboardingProfileReviewStep';
import { ONBOARDING_STEPS } from '@/features/dashboard/organisms/onboarding-v2/shared/types';
import { ReleasesEmptyState } from '@/features/dashboard/organisms/release-provider-matrix/ReleasesEmptyState';
import { ShellReleasesView } from '@/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleasesView';
import { INTERNAL_DJ_DEMO_PERSONA } from '@/lib/demo-personas';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import type { InsightCategory } from '@/types/insights';
import { DemoAuthShell } from './DemoAuthShell';
import { DemoClientProviders } from './DemoClientProviders';
import { DemoReleaseLandingSurface } from './DemoReleaseLandingSurface';
import { DemoReleasePresaveSurface } from './DemoReleasePresaveSurface';
import { DemoReleasesExperience } from './DemoReleasesExperience';
import { DemoReleaseTasksSurface } from './DemoReleaseTasksSurface';
import { DemoReleaseTrackedLinksSurface } from './DemoReleaseTrackedLinksSurface';
import { DemoSettingsPanel } from './DemoSettingsPanel';
import { DemoTimWhiteProfileSurface } from './DemoTimWhiteProfileSurface';
import { createDemoReleaseExperienceAdapter } from './demo-release-experience-adapter';
import {
  DEMO_EARNINGS_RESPONSE,
  DEMO_ENRICHED_PROFILE,
  DEMO_HANDLE_VALIDATION,
  DEMO_INSIGHTS,
  DEMO_PROFILE_SOCIAL_LINKS,
} from './demo-surface-fixtures';
import { DEMO_DASHBOARD_DATA } from './mock-dashboard-data';
import {
  DEMO_RELEASE_SIDEBAR_FIXTURES,
  DEMO_RELEASE_VIEW_MODELS,
  DEMO_RELEASED_VIEW_MODELS,
} from './mock-release-data';
import { SettingsDemoHarness } from './SettingsDemoHarness';
import type { DemoShowcaseSurfaceId } from './showcase-surfaces';

type DemoRenderableSurfaceId = Exclude<DemoShowcaseSurfaceId, 'public-profile'>;

// Studio previews pull in the full registry; other demo surfaces do not need it.
const DemoDesignStudioShowcase = dynamic(() =>
  import('./DemoDesignStudioShowcase').then(mod => mod.DemoDesignStudioShowcase)
);

const RELEASE_SHOWCASE_STATES = [
  'populated',
  'disconnected',
  'connected-empty',
  'importing',
  'failed',
  'partial',
] as const;

type ReleaseShowcaseState = (typeof RELEASE_SHOWCASE_STATES)[number];

interface DemoShowcaseSurfaceProps {
  readonly surface: DemoRenderableSurfaceId;
}

const DEMO_TIM_WHITE_HANDLE_VALIDATION = {
  ...DEMO_HANDLE_VALIDATION,
  suggestions: [],
};

function DemoShowcasePanel({
  testId,
  children,
}: Readonly<{
  testId: string;
  children: React.ReactNode;
}>) {
  return (
    <DemoAuthShell>
      <AppShellContentPanel
        maxWidth='wide'
        frame='none'
        contentPadding='none'
        scroll='page'
        data-testid={testId}
      >
        <section className='overflow-hidden px-4 py-4 sm:px-5 sm:py-5'>
          {children}
        </section>
      </AppShellContentPanel>
    </DemoAuthShell>
  );
}

function DemoOnboardingShowcase({
  children,
  stableStageHeight = 'default',
  testId,
}: Readonly<{
  children: React.ReactNode;
  stableStageHeight?: 'default' | 'tall';
  testId: string;
}>) {
  return (
    <div data-testid={testId}>
      <DemoClientProviders>
        <OnboardingExperienceShell
          mode='standalone'
          stableStageHeight={stableStageHeight}
          data-testid={`${testId}-shell`}
        >
          {children}
        </OnboardingExperienceShell>
      </DemoClientProviders>
    </div>
  );
}

function isReleaseShowcaseState(
  value: string | null
): value is ReleaseShowcaseState {
  return RELEASE_SHOWCASE_STATES.includes(value as ReleaseShowcaseState);
}

function DemoReleasesShowcaseState({
  state,
}: Readonly<{ state: ReleaseShowcaseState }>) {
  if (state === 'populated') {
    return <DemoReleasesExperience />;
  }

  if (state === 'failed' || state === 'partial') {
    return (
      <DemoShowcasePanel testId={`demo-showcase-releases-${state}`}>
        <ReleasesEmptyState
          onConnectSpotify={() => {}}
          enrichmentStatus={state}
          onRetryEnrichment={() => {}}
        />
      </DemoShowcasePanel>
    );
  }

  return (
    <DemoAuthShell>
      <ShellReleasesView
        releases={[]}
        providerConfig={providerConfig}
        primaryProviders={primaryProviderKeys}
        artistName={INTERNAL_DJ_DEMO_PERSONA.profile.displayName}
        spotifyConnected={state !== 'disconnected'}
        appleMusicConnected={state !== 'disconnected'}
        allowArtworkDownloads
        initialImporting={state === 'importing'}
        initialTotalCount={state === 'importing' ? 12 : 0}
        experienceAdapter={createDemoReleaseExperienceAdapter({
          releases: DEMO_RELEASE_VIEW_MODELS,
          sidebarDataByReleaseId: DEMO_RELEASE_SIDEBAR_FIXTURES,
        })}
      />
    </DemoAuthShell>
  );
}

export function DemoShowcaseSurface({
  surface,
}: Readonly<DemoShowcaseSurfaceProps>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const searchParams = useSearchParams();
  const isTimWhiteProfile = searchParams.get('profile') === 'tim-white';
  const [handleInput, setHandleInput] = useState(
    isTimWhiteProfile
      ? TIM_WHITE_PROFILE.publicProfileHandle
      : INTERNAL_DJ_DEMO_PERSONA.profile.handle
  );
  const [selectedInsightCategory, setSelectedInsightCategory] = useState<
    InsightCategory | 'all'
  >('all');
  const noop = useCallback(() => {}, []);
  const demoInsights = useMemo(
    () =>
      selectedInsightCategory === 'all'
        ? DEMO_INSIGHTS
        : DEMO_INSIGHTS.filter(
            insight => insight.category === selectedInsightCategory
          ),
    [selectedInsightCategory]
  );
  const demoDetectedLinks = useMemo(
    () => DEMO_PROFILE_SOCIAL_LINKS.map(convertDbLinkToDetected),
    []
  );

  switch (surface) {
    case 'analytics':
      return (
        <DemoAuthShell>
          <InsightsPanelView
            insights={demoInsights}
            isLoading={false}
            error={null}
            selectedCategory={selectedInsightCategory}
            onCategoryChange={setSelectedInsightCategory}
            onGenerate={noop}
            onRetry={noop}
            isGenerating={false}
            testId='demo-showcase-analytics'
          />
        </DemoAuthShell>
      );
    case 'audience': {
      const overview = makeAudienceOverview(1204, 312, 86);
      return (
        <DemoAuthShell>
          <AppShellContentPanel
            frame='none'
            contentPadding='none'
            surfaceMode='table'
            data-testid='demo-showcase-audience'
          >
            <div className='min-h-0 flex-1'>
              <DashboardAudienceClient
                mode='members'
                view='identified'
                sort='lastSeen'
                direction='desc'
                initialRows={overview.people}
                overview={overview}
                page={1}
                pageSize={20}
                total={overview.peopleCount}
                subscriberCount={overview.counts.identified}
                totalAudienceCount={overview.counts.all}
                filters={{ segments: [] }}
              />
            </div>
          </AppShellContentPanel>
        </DemoAuthShell>
      );
    }
    case 'earnings':
      return (
        <SettingsDemoHarness
          dashboardData={DEMO_DASHBOARD_DATA}
          earningsData={DEMO_EARNINGS_RESPONSE}
        >
          <div data-testid='demo-showcase-earnings'>
            {searchParams.get('view') === 'qr' ? (
              <EarningsTab />
            ) : (
              <DashboardPay />
            )}
          </div>
        </SettingsDemoHarness>
      );
    case 'links':
      return (
        <SettingsDemoHarness shell='page' testId='demo-showcase-links'>
          <div className='flex min-h-0 flex-1'>
            <GroupedLinksManager
              initialLinks={demoDetectedLinks}
              creatorName={INTERNAL_DJ_DEMO_PERSONA.profile.displayName}
              isMusicProfile
              suggestionsEnabled={false}
              sidebarOpen={false}
              className='flex-1'
            />
          </div>
        </SettingsDemoHarness>
      );
    case 'releases': {
      const requestedState = searchParams.get('state');
      const state = isReleaseShowcaseState(requestedState)
        ? requestedState
        : 'populated';

      return <DemoReleasesShowcaseState state={state} />;
    }
    case 'released-catalog':
      return (
        <DemoReleasesExperience captureReleases={DEMO_RELEASED_VIEW_MODELS} />
      );
    case 'settings':
      return (
        <DemoShowcasePanel testId='demo-showcase-settings'>
          <DemoSettingsPanel />
        </DemoShowcasePanel>
      );
    case 'release-landing':
      return <DemoReleaseLandingSurface />;
    case 'release-tracked-links':
      return <DemoReleaseTrackedLinksSurface />;
    case 'release-presave':
      return <DemoReleasePresaveSurface />;
    case 'release-tasks':
      return <DemoReleaseTasksSurface />;
    case 'tim-white-profile':
      return <DemoTimWhiteProfileSurface />;
    case 'music-ai-command':
      return (
        <DemoDesignStudioShowcase
          itemId='music-ai-command-surface'
          testId='demo-showcase-music-ai-command'
        />
      );
    case 'shell-lyrics':
      return (
        <DemoDesignStudioShowcase
          itemId='lyrics-view'
          testId='demo-showcase-shell-lyrics'
        />
      );
    case 'shell-library':
      return (
        <DemoDesignStudioShowcase
          itemId='library-view'
          testId='demo-showcase-shell-library'
        />
      );
    case 'shell-track':
      return (
        <DemoDesignStudioShowcase
          itemId='track-view'
          testId='demo-showcase-shell-track'
        />
      );
    case 'onboarding-handle':
      return (
        <DemoOnboardingShowcase
          stableStageHeight='tall'
          testId='demo-showcase-onboarding-handle'
        >
          <OnboardingHandleStep
            title={ONBOARDING_STEPS[0].title}
            prompt={ONBOARDING_STEPS[0].prompt}
            handleInput={handleInput}
            isHydrated
            handleValidation={
              isTimWhiteProfile
                ? DEMO_TIM_WHITE_HANDLE_VALIDATION
                : DEMO_HANDLE_VALIDATION
            }
            stateError={null}
            isSubmitting={false}
            isTransitioning={false}
            ctaDisabledReason={null}
            inputRef={inputRef}
            onHandleChange={setHandleInput}
            onSubmit={noop}
            onSuggestionClick={setHandleInput}
          />
        </DemoOnboardingShowcase>
      );
    case 'onboarding-dsp':
      return (
        <DemoOnboardingShowcase testId='demo-showcase-onboarding-dsp'>
          <OnboardingDspStep
            title={ONBOARDING_STEPS[1].title}
            prompt={ONBOARDING_STEPS[1].prompt}
            onConnected={noop}
            onSkip={noop}
            isTransitioning={false}
          />
        </DemoOnboardingShowcase>
      );
    case 'onboarding-profile-review':
      return (
        <DemoOnboardingShowcase testId='demo-showcase-onboarding-profile-review'>
          <OnboardingProfileReviewStep
            title='Your profile'
            prompt='Review your profile before going live.'
            enrichedProfile={DEMO_ENRICHED_PROFILE}
            handle={INTERNAL_DJ_DEMO_PERSONA.profile.handle}
            onGoToDashboard={noop}
            isEnriching={false}
            existingAvatarUrl={DEMO_ENRICHED_PROFILE.imageUrl}
            existingBio={DEMO_ENRICHED_PROFILE.bio}
            existingGenres={DEMO_ENRICHED_PROFILE.genres}
            isStepResume
          />
        </DemoOnboardingShowcase>
      );
    default: {
      const exhaustiveCheck: never = surface;
      return exhaustiveCheck;
    }
  }
}

'use client';

// @coverage-via apps/web/tests/unit/demo/demo-releases-experience.test.tsx

import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import {
  primaryProviderKeys,
  providerConfig,
} from '@/app/app/(shell)/dashboard/releases/config';
import { ShellReleasesView } from '@/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleasesView';
import {
  FOUNDER_DEMO_PERSONA,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-personas';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { DemoAuthShell } from './DemoAuthShell';
import { createDemoReleaseExperienceAdapter } from './demo-release-experience-adapter';
import { FOUNDER_DEMO_DASHBOARD_DATA } from './mock-dashboard-data';
import {
  DEMO_RELEASE_SIDEBAR_FIXTURES,
  DEMO_RELEASE_VIEW_MODELS,
  FOUNDER_DEMO_RELEASE_SIDEBAR_FIXTURES,
  FOUNDER_DEMO_RELEASE_VIEW_MODELS,
  makeFounderSidebarFixtures,
} from './mock-release-data';

type DemoReleasesExperienceVariant = 'internal-dj' | 'founder';

/**
 * DemoReleasesExperience — the full demo page content wrapped in the real
 * authenticated app shell (sidebar, header, nav) fed by mock data.
 *
 * Prospects and screenshots use the same shell release list as `/app/releases`.
 * The demo adapter supplies deterministic fixtures and disables live mutations.
 */
export function DemoReleasesExperience({
  dashboardData,
  variant = 'internal-dj',
  capturePlayer,
  captureReleases,
  initialReleaseId,
  hoverSelectsRelease = false,
}: {
  readonly dashboardData?: DashboardData;
  readonly variant?: DemoReleasesExperienceVariant;
  /** Forces the capture-player demo state; production still opts in via the
   * capturePlayer=1 URL (stories cannot rely on search params in vitest). */
  readonly capturePlayer?: boolean;
  /** Founder-catalog release list that replaces the persona's own (hero capture). */
  readonly captureReleases?: readonly ReleaseViewModel[];
  /** Opens this release's right rail on first render. */
  readonly initialReleaseId?: string;
  /** Hover/focus on a row swaps the right rail; nothing else is interactive. */
  readonly hoverSelectsRelease?: boolean;
} = {}) {
  const urlCapturePlayer = useSearchParams().get('capturePlayer') === '1';
  const captureActive = capturePlayer ?? urlCapturePlayer;
  const useFounder = variant === 'founder' || captureActive;
  const persona = useFounder ? FOUNDER_DEMO_PERSONA : INTERNAL_DJ_DEMO_PERSONA;
  const releases =
    captureReleases ??
    (useFounder ? FOUNDER_DEMO_RELEASE_VIEW_MODELS : DEMO_RELEASE_VIEW_MODELS);
  const sidebarDataByReleaseId = useMemo(() => {
    if (captureReleases) return makeFounderSidebarFixtures(captureReleases);
    return useFounder
      ? FOUNDER_DEMO_RELEASE_SIDEBAR_FIXTURES
      : DEMO_RELEASE_SIDEBAR_FIXTURES;
  }, [captureReleases, useFounder]);

  return (
    <DemoAuthShell
      dashboardData={
        dashboardData ?? (useFounder ? FOUNDER_DEMO_DASHBOARD_DATA : undefined)
      }
      releasesForQuery={releases}
      capturePlayer={captureActive}
    >
      <ShellReleasesView
        releases={releases}
        providerConfig={providerConfig}
        primaryProviders={primaryProviderKeys}
        artistName={persona.profile.displayName}
        allowArtworkDownloads
        spotifyConnected
        appleMusicConnected
        initialReleaseId={initialReleaseId}
        hoverSelectsRelease={hoverSelectsRelease}
        experienceAdapter={createDemoReleaseExperienceAdapter({
          releases,
          sidebarDataByReleaseId,
        })}
      />
    </DemoAuthShell>
  );
}

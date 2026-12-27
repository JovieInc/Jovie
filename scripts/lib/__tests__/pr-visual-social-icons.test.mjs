import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('PR visual capture routing for brand glyph data (JOV-7140)', () => {
  it('routes brand glyph data to the public profile that renders it', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/social-icons/icon-data.ts',
        'apps/web/lib/social-icons/normalize.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});

describe('PR visual capture routing for DSP image sizing (JOV-8737)', () => {
  it('routes DSP image routing to the public profile that renders the art', () => {
    expect(routeChangedFiles(['apps/web/lib/utils/dsp-images.ts'])).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});

describe('PR visual capture routing for Presence (JOV-7140)', () => {
  it('routes Presence workspace and surface logic to the Presence fixture', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/app/(shell)/profiles/ProfilesWorkspace.tsx',
        'apps/web/lib/profile-surfaces/workspace.ts',
        'apps/web/lib/screen-cert/PresenceProfilesRenderFixture.tsx',
      ]).routes
    ).toEqual(['/renders/surfaces/presence-connections']);
  });

  it('routes presence-loop copy to the fixture, not the signed-in page', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/presence-loop/health.ts',
        'apps/web/lib/presence-loop/adapter.ts',
      ]).routes
    ).toEqual(['/renders/surfaces/presence-connections']);
  });

  it('routes Fix Photo sync rail stories to the Presence fixture', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/presence/PresencePhotoSyncRail.stories.tsx',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/renders/surfaces/presence-connections'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('keeps public profile files on the public profile capture', () => {
    expect(
      routeChangedFiles(['apps/web/components/profile/ProfileHeader.tsx'])
        .routes
    ).toEqual(['/demo/showcase/public-profile']);
  });
});

describe('PR visual capture routing for Subs links (JOV-16269)', () => {
  it.each([
    'apps/web/app/api/dashboard/social-links/route.shared.ts',
    'apps/web/lib/ingestion/avatar/candidate-extractor.ts',
    'apps/web/lib/utils/context-aware-links.ts',
  ])('captures the public profile for %s', file => {
    expect(routeChangedFiles([file])).toMatchObject({
      routes: ['/demo/showcase/public-profile'],
      review_status: 'advisory',
    });
  });

  it.each([
    'apps/web/lib/utils/platform-detection/detector.ts',
    'apps/web/lib/utils/platform-detection/registry.ts',
    'apps/web/lib/utils/platform-detection/subs.ts',
    'apps/web/lib/utils/platform-detection/validator.ts',
  ])('captures both consumers of %s', file => {
    expect(routeChangedFiles([file])).toMatchObject({
      routes: [
        '/demo/showcase/public-profile',
        '/renders/surfaces/presence-connections',
      ],
      review_status: 'advisory',
    });
  });

  it('still requires capture coverage for unregistered dependencies', () => {
    const file = 'apps/web/lib/utils/platform-detection/unregistered.ts';
    expect(routeChangedFiles([file])).toMatchObject({
      routes: [],
      review_status: 'unavailable',
      missingCoverage: [{ file, reason: 'unsupported-surface' }],
    });
  });
});

describe('PR visual capture routing for canonical link labels (JOV-16906)', () => {
  const rail =
    '/iframe.html?id=features-dashboard-profilecontactsidebar-profileraildetails--links-only&viewMode=story';

  it('covers the rail, Identity, and public profile when shared labels change', () => {
    expect(
      routeChangedFiles(['apps/web/lib/profile-surfaces/presence-labels.ts'])
    ).toMatchObject({
      routes: [
        '/demo/showcase/public-profile',
        rail,
        '/renders/surfaces/presence-connections',
      ],
      review_status: 'advisory',
    });
  });

  it('checks consumer-specific adapters on their rendered surfaces', () => {
    expect(
      routeChangedFiles(['apps/web/lib/utils/social-platform.ts']).routes
    ).toEqual([rail]);
    expect(
      routeChangedFiles(['apps/web/lib/utils/public-url.ts']).routes
    ).toEqual(['/demo/showcase/public-profile']);
  });
});

import { describe, expect, it } from 'vitest';
import { hasLaunchCaptureState } from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

// JOV-5459: the signed-in audit fixes (DE-01, DE-04) change app components the
// secretless capture cannot reach on their real routes. Each must route to a
// render fixture of the actual component, never fail open or closed as an
// unsupported surface.
describe('app render fixture routing', () => {
  it.each([
    [
      'apps/web/app/app/(shell)/OpportunityInboxRoute.tsx',
      '/renders/surfaces/home-survey',
    ],
    [
      'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.tsx',
      '/renders/surfaces/home-survey',
    ],
    [
      'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.survey.stories.tsx',
      '/renders/surfaces/home-survey',
    ],
    [
      'apps/web/lib/screen-cert/HomeSurveyRenderFixture.tsx',
      '/renders/surfaces/home-survey',
    ],
    [
      'apps/web/components/features/library/library-catalog-columns.tsx',
      '/renders/surfaces/library-catalog',
    ],
    [
      'apps/web/components/features/dashboard/release-tasks/MetadataAgentPanel.tsx',
      '/renders/surfaces/metadata-agent',
    ],
    [
      'apps/web/app/app/(shell)/settings/referral/page.tsx',
      '/renders/surfaces/referral-link',
    ],
    [
      'apps/web/app/app/(shell)/settings/referral/ReferralLinkRowView.tsx',
      '/renders/surfaces/referral-link',
    ],
  ])('captures %s at %s', (file, route) => {
    const routing = routeChangedFiles([file]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([route]);
  });

  it.each([
    'apps/web/lib/screen-cert/app-render-surfaces.ts',
    'apps/web/app/(dynamic)/renders/surfaces/[surface]/page.tsx',
    'apps/web/app/(marketing)/renders/surfaces/[surface]/page.tsx',
  ])(
    'captures every fixture when the shared route or registry changes: %s',
    file => {
      expect(routeChangedFiles([file]).routes).toEqual([
        '/renders/surfaces/home-survey',
        '/renders/surfaces/library-catalog',
        '/renders/surfaces/library-work',
        '/renders/surfaces/metadata-agent',
        '/renders/surfaces/presence-connections',
        '/renders/surfaces/referral-link',
      ]);
    }
  );

  // PR #27157 failed the gate: Work page source had no producer. The Work
  // fixture renders the real LibrarySurface with the inspector's Files tab.
  it.each([
    'apps/web/app/app/(shell)/library/LibrarySurface.tsx',
    'apps/web/app/app/(shell)/library/LibraryImportMenu.tsx',
    'apps/web/app/app/(shell)/library/library-text-search.ts',
    'apps/web/app/app/(shell)/library/library-status-bar.tsx',
    'apps/web/components/features/library/LibraryFilesPanel.tsx',
    'apps/web/lib/screen-cert/LibraryWorkRenderFixture.tsx',
  ])('captures Work source %s on the Work fixture', file => {
    const routing = routeChangedFiles([file]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual(['/renders/surfaces/library-work']);
    expect(routing.review_status).toBe('advisory');
  });

  it('captures the PR #27157 change set with no missing coverage', () => {
    const routing = routeChangedFiles([
      'apps/web/app/app/(shell)/library/LibraryImportMenu.tsx',
      'apps/web/app/app/(shell)/library/LibrarySurface.tsx',
      'apps/web/app/app/(shell)/library/library-text-search.ts',
      'apps/web/tests/unit/library/LibrarySurface.test.tsx',
      'apps/web/tests/unit/library/LibrarySurface.toolbar.test.tsx',
      'apps/web/tests/unit/library/library-text-search.test.ts',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual(['/renders/surfaces/library-work']);
  });

  it('keeps the catalog columns on the catalog fixture', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/library/library-catalog-columns.tsx',
      ]).routes
    ).toEqual(['/renders/surfaces/library-catalog']);
  });

  it.each([
    'apps/web/app/app/(shell)/library/page.tsx',
    'apps/web/app/app/(shell)/library/actions.ts',
    'apps/web/app/app/(shell)/library/library-read.server.ts',
    'apps/web/app/app/(shell)/library/LibraryPageClient.tsx',
    'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
    'apps/web/app/app/(shell)/library/promotion/[releaseId]/PrivatePromotionForm.tsx',
  ])('leaves %s, which Work does not paint, unsupported', file => {
    expect(routeChangedFiles([file])).toMatchObject({
      routes: [],
      review_status: 'unavailable',
      missingCoverage: [{ file, reason: 'unsupported-surface' }],
    });
  });

  it('keeps an explicit missing state for inspector panels the capture does not open', () => {
    const file =
      'apps/web/components/features/library/WorkInspectorActions.tsx';
    expect(routeChangedFiles([file])).toMatchObject({
      routes: ['/renders/surfaces/library-work'],
      review_status: 'unavailable',
      missingCoverage: [
        {
          file,
          reason: 'missing-state-producer',
          requiredState: 'work-inspector-overview',
        },
      ],
    });
  });
});

describe('album-art storage visual evidence', () => {
  const route = '/renders/surfaces/album-art';

  it.each([
    'apps/web/app/(dynamic)/renders/surfaces/album-art/page.tsx',
    'apps/web/lib/security/content-security-policy.ts',
    'apps/web/lib/services/album-art/public-origin.ts',
    'apps/web/lib/services/album-art/storage.ts',
    'apps/web/lib/screen-cert/AlbumArtRenderFixture.tsx',
  ])('requires the populated album-art card for %s', file => {
    expect(routeChangedFiles([file])).toEqual({
      shouldReview: true,
      routes: [route],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('requires evidence that the generated previews loaded', () => {
    expect(hasLaunchCaptureState(route, {})).toBe(false);
    expect(
      hasLaunchCaptureState(route, {
        state: 'album-art-candidate-previews-loaded',
        presentationOnly: true,
      })
    ).toBe(true);
  });
});

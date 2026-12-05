import { describe, expect, it } from 'vitest';
import {
  OVIE_DISCUSSION_CAPTURE_ROUTE,
  routeChangedFiles,
} from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  REQUIRED_CAPTURE_VIEWPORTS,
  validateCaptureManifest,
} from '../../../.github/scripts/pr-visual-review.mjs';

const FOUNDER_FUNNEL_ROUTE = '/renders/surfaces/founder-funnel';
const FOUNDER_FUNNEL_FILES = [
  'apps/web/app/(dynamic)/renders/surfaces/founder-funnel/page.tsx',
  'apps/web/components/features/admin/hud/FounderFunnelBand.tsx',
  'apps/web/lib/screen-cert/FounderFunnelRenderFixture.tsx',
];

// JOV-5459: the signed-in audit fixes (DE-01, DE-04) change app components the
// secretless capture cannot reach on their real routes. Each must route to a
// render fixture of the actual component, never fail open or closed as an
// unsupported surface.
describe('app render fixture routing', () => {
  it('requires both Ovie discussion links on one fixture in both viewports', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/admin/hud/OvieComposerDock.tsx',
      'apps/web/components/features/admin/hud/OvieInbox.tsx',
      'apps/web/lib/ovie/discuss-decision.ts',
      'apps/web/lib/screen-cert/LazyOvieDiscussionRenderFixture.tsx',
      'apps/web/lib/screen-cert/OvieDiscussionRenderFixture.tsx',
    ]);
    expect(routing).toMatchObject({
      routes: [OVIE_DISCUSSION_CAPTURE_ROUTE],
      review_status: 'advisory',
    });
    expect(routing.missingCoverage).toBeUndefined();
    expect(
      routeChangedFiles([
        'apps/web/components/features/admin/hud/UnreviewedPanel.tsx',
      ]).review_status
    ).toBe('unavailable');

    const evidence = {
      state: 'ovie-discussion-loaded',
      discussionHref: '/app/ov/chat?discuss=summer%3Acapture-decision',
      surfaces: ['ovie-composer-dock', 'ovie-inbox'],
      presentationOnly: true,
    };
    const captures = REQUIRED_CAPTURE_VIEWPORTS.map(viewport => ({
      route: OVIE_DISCUSSION_CAPTURE_ROUTE,
      viewport,
      status: 'captured',
      path: `ovie-discussion-${viewport}.png`,
      observed: evidence,
    }));
    const verify = entries =>
      validateCaptureManifest({ routes: routing.routes, captures: entries });
    expect(verify(captures).ok).toBe(true);
    for (const observed of [
      { ...evidence, surfaces: ['ovie-inbox'] },
      { ...evidence, discussionHref: '/app/ov/chat' },
    ]) {
      expect(verify([{ ...captures[0], observed }, captures[1]]).ok).toBe(
        false
      );
    }
  });

  it('routes the Founder Funnel and its fixture without certifying other operator screens', () => {
    const otherOperatorFile = 'apps/web/app/app/(shell)/admin/growth/page.tsx';
    for (const file of FOUNDER_FUNNEL_FILES) {
      expect(routeChangedFiles([file])).toMatchObject({
        routes:
          file === FOUNDER_FUNNEL_FILES[0]
            ? [FOUNDER_FUNNEL_ROUTE, OVIE_DISCUSSION_CAPTURE_ROUTE]
            : [FOUNDER_FUNNEL_ROUTE],
        review_status: 'advisory',
      });
    }
    expect(routeChangedFiles([otherOperatorFile])).toMatchObject({
      routes: [],
      review_status: 'unavailable',
      missingCoverage: [
        { file: otherOperatorFile, reason: 'unsupported-surface' },
      ],
    });
  });

  it('captures both Founder Funnel states and the release presentation diff', () => {
    const routing = routeChangedFiles([
      ...FOUNDER_FUNNEL_FILES,
      'apps/web/components/atoms/FooterLink.tsx',
      'apps/web/components/molecules/WrappedSocialLink.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.stories.tsx',
    ]);
    expect(routing.routes).toEqual([
      '/',
      '/jovie-screen-fixture/screen-cert-release',
      FOUNDER_FUNNEL_ROUTE,
      OVIE_DISCUSSION_CAPTURE_ROUTE,
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    const captures = routing.routes.flatMap(route =>
      REQUIRED_CAPTURE_VIEWPORTS.map(viewport => ({
        route,
        viewport,
        status: 'captured',
        path: `${route.replaceAll('/', '-')}-${viewport}.png`,
        observed:
          route === FOUNDER_FUNNEL_ROUTE
            ? {
                state: 'founder-funnel-loaded',
                description:
                  'Accounts created during the fixture window. Inspect underlying entities.',
                presentationOnly: true,
              }
            : route === OVIE_DISCUSSION_CAPTURE_ROUTE
              ? {
                  state: 'ovie-discussion-loaded',
                  discussionHref:
                    '/app/ov/chat?discuss=summer%3Acapture-decision',
                  surfaces: ['ovie-composer-dock', 'ovie-inbox'],
                  presentationOnly: true,
                }
              : undefined,
      }))
    );
    expect(captures).toHaveLength(8);
    expect(
      validateCaptureManifest({ routes: routing.routes, captures })
    ).toEqual({ ok: true, failures: [] });
  });

  it('renders Home when only its browser capture producer changes', () => {
    expect(
      routeChangedFiles(['.github/scripts/pr-visual-capture-home-survey.mjs'])
    ).toMatchObject({
      shouldReview: true,
      routes: ['/renders/surfaces/home-survey'],
      review_status: 'advisory',
    });
  });

  it.each([
    '.github/scripts/pr-visual-capture-home-survey.test.mjs',
    '.github/scripts/pr-visual-capture-home-survey.mjs.backup',
  ])('keeps unregistered producer neighbors outside capture: %s', file => {
    expect(routeChangedFiles([file])).toMatchObject({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
    });
  });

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
    [
      'apps/web/app/app/(shell)/settings/connectors/ConnectorsClient.tsx',
      '/renders/surfaces/settings-connectors',
    ],
    [
      'apps/web/components/features/connectors/ConnectorCard.tsx',
      '/renders/surfaces/settings-connectors',
    ],
    [
      'apps/web/lib/connectors/registry.ts',
      '/renders/surfaces/settings-connectors',
    ],
    [
      'apps/web/lib/screen-cert/SettingsConnectorsRenderFixture.tsx',
      '/renders/surfaces/settings-connectors',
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
        '/renders/surfaces/settings-connectors',
      ]);
    }
  );

  it.each([
    'apps/web/app/app/(shell)/settings/connectors/connectors-data.ts',
    'apps/web/lib/connectors/availability.server.ts',
    'apps/web/lib/connectors/token-vault.ts',
    'apps/web/lib/connectors/types.ts',
  ])('skips non-rendering connectors source %s', file => {
    expect(routeChangedFiles([file])).toMatchObject({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
  });

  it('captures the JOV-7363 connectors change set with no missing coverage', () => {
    const routing = routeChangedFiles([
      'apps/web/app/app/(shell)/settings/connectors/ConnectorsClient.test.tsx',
      'apps/web/app/app/(shell)/settings/connectors/ConnectorsClient.tsx',
      'apps/web/app/app/(shell)/settings/connectors/connectors-data.ts',
      'apps/web/components/features/connectors/ConnectorCard.test.tsx',
      'apps/web/components/features/connectors/ConnectorCard.tsx',
      'apps/web/lib/connectors/availability.server.test.ts',
      'apps/web/lib/connectors/availability.server.ts',
      'apps/web/lib/connectors/registry.ts',
      'apps/web/lib/connectors/token-vault.test.ts',
      'apps/web/lib/connectors/token-vault.ts',
      'apps/web/lib/connectors/types.ts',
      'apps/web/tests/unit/api/connectors/google/callback.test.ts',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual(['/renders/surfaces/settings-connectors']);
    expect(routing.review_status).toBe('advisory');
  });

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

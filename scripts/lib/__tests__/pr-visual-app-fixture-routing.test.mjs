import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { evaluateVisualEvidence } from '../../../.github/scripts/pr-visual-evidence-gate.mjs';
import {
  REQUIRED_CAPTURE_VIEWPORTS,
  validateCaptureManifest,
} from '../../../.github/scripts/pr-visual-review.mjs';

const FOUNDER_FUNNEL_ROUTE = '/renders/surfaces/founder-funnel';
const FOUNDER_FUNNEL_FILES = [
  'apps/web/app/(dynamic)/renders/surfaces/founder-funnel/page.tsx',
  'apps/web/components/features/admin/hud/FounderFunnelBand.tsx',
  'apps/web/lib/screen-cert/FounderFunnelRenderFixture.tsx',
  'apps/web/app/app/(shell)/admin/_components/AdminConversionFunnelSection.tsx',
];

// JOV-5459: the signed-in audit fixes (DE-01, DE-04) change app components the
// secretless capture cannot reach on their real routes. Each must route to a
// render fixture of the actual component, never fail open or closed as an
// unsupported surface.
describe('app render fixture routing', () => {
  it.each([
    [
      'SpotifyAccountIdentity.tsx',
      'features-admin-spotifyaccountidentity--display-name',
    ],
    [
      'waitlist-table/AdminWaitlistTableUnified.stories.tsx',
      'admin-tables-waitlist--identity-links',
    ],
    [
      'waitlist-table/utils/column-renderers.tsx',
      'admin-tables-waitlist--identity-links',
    ],
  ])('routes admin %s to a populated story', (file, story) => {
    const plan = routeChangedFiles([
      `apps/web/components/features/admin/${file}`,
    ]);
    expect(plan.routes).toEqual([`/iframe.html?id=${story}&viewMode=story`]);
    expect(plan.missingCoverage).toBeUndefined();
  });

  it('routes chat markup and merch replay, but not outcome scoring, to the fixture', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/chat/markdoc.ts',
        'apps/web/lib/chat/tool-output-cap.ts',
        'apps/web/lib/eval/turn-outcome.ts',
        'apps/web/lib/markdown/streamdown-config.ts',
        'apps/web/lib/merch/design-preview.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/renders/surfaces/chat-tool-result'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('routes the Founder Funnel and its fixture without certifying other operator screens', () => {
    const otherOperatorFile = 'apps/web/app/app/(shell)/admin/example/page.tsx';
    for (const file of FOUNDER_FUNNEL_FILES) {
      expect(routeChangedFiles([file])).toMatchObject({
        routes: [FOUNDER_FUNNEL_ROUTE],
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

  it.each([
    [
      'apps/web/components/features/presence/presence-workspace.module.css',
      ['/renders/surfaces/presence-connections'],
    ],
    [
      'apps/web/components/organisms/table/atoms/AudienceMobileCard.tsx',
      ['/demo/audience?capture=crm'],
    ],
    [
      'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.tsx',
      ['/demo/showcase/releases'],
    ],
    [
      'apps/web/lib/utils/date-formatting.ts',
      [
        '/renders/surfaces/chat-tool-result',
        '/renders/surfaces/settings-connectors',
      ],
    ],
  ])('captures the populated state that paints %s', (file, routes) => {
    const plan = routeChangedFiles([file]);
    expect(plan.routes).toEqual(routes);
    expect(plan.missingCoverage).toBeUndefined();
  });

  it('routes the Growth Board to its populated story', () => {
    expect(
      routeChangedFiles(['apps/web/app/app/(shell)/admin/growth/page.tsx'])
    ).toMatchObject({
      routes: ['/iframe.html?id=admin-growth-board--desktop&viewMode=story'],
      review_status: 'advisory',
    });
  });

  it('routes the Costs page, ledger and reader changes to the same alert story', () => {
    const costsFiles = [
      'apps/web/components/features/admin/CompanyBurnLedger.stories.tsx',
      'apps/web/app/app/(shell)/admin/costs/CompanyBurnLedger.tsx',
      'apps/web/app/app/(shell)/admin/costs/CostToDeliver.tsx',
      'apps/web/app/app/(shell)/admin/costs/page.tsx',
      'apps/web/lib/ovie/cost-ledger/company-burn.server.ts',
      'apps/web/lib/ovie/cost-ledger/company-burn.ts',
      'apps/web/lib/ovie/cost-ledger/provider-delivery.fixture.ts',
      'apps/web/lib/ovie/cost-ledger/provider-delivery.ts',
    ];
    for (const file of costsFiles) {
      const result = routeChangedFiles([file]);
      expect(result).toMatchObject({
        routes: [
          '/iframe.html?id=admin-costs-company-burn-ledger--with-alerts&viewMode=story',
        ],
        review_status: 'advisory',
      });
      expect(result.missingCoverage).toBeUndefined();
    }
  });

  it('routes the metric UI to actual fixtures without treating backend reads as UI', () => {
    const result = routeChangedFiles([
      ...FOUNDER_FUNNEL_FILES,
      'apps/web/lib/admin/founder-funnel.ts',
      'apps/web/lib/ovie/shipping-state/live.ts',
      'apps/web/lib/ovie/company-operations.ts',
      'apps/web/components/features/admin/FunnelMetricsStrip.tsx',
      'apps/web/components/features/admin/hud/FounderConversionHud.stories.tsx',
      'apps/web/components/features/admin/hud/HudKpiSubgrid.tsx',
    ]);
    expect(result.routes).toEqual(
      [
        '/iframe.html?id=admin-hud-founderconversionhud--default&viewMode=story',
        '/iframe.html?id=features-admin-funnelmetricsstrip-states--partial-mercury-unavailable&viewMode=story',
        '/iframe.html?id=features-admin-hud-hudkpisubgrid--default&viewMode=story',
        '/iframe.html?id=features-admin-hud-ovieceooverview--default&viewMode=story',
        FOUNDER_FUNNEL_ROUTE,
      ].sort((a, b) => a.localeCompare(b))
    );
    expect(result.missingCoverage).toBeUndefined();
  });

  it('fits the Founder Funnel and release presentation diff in eight captures', () => {
    const routing = routeChangedFiles([
      ...FOUNDER_FUNNEL_FILES,
      'apps/web/components/atoms/FooterLink.tsx',
      'apps/web/components/molecules/WrappedSocialLink.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.stories.tsx',
    ]);
    expect(routing.routes).toEqual([
      '/iframe.html?id=atoms-footerlink-states--partial-required-only&viewMode=story',
      '/iframe.html?id=molecules-wrappedsociallink-states--partial-internal-link&viewMode=story',
      '/jovie-screen-fixture/screen-cert-release',
      FOUNDER_FUNNEL_ROUTE,
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    const captures = routing.routes.flatMap(route =>
      REQUIRED_CAPTURE_VIEWPORTS.map(viewport => ({
        route,
        viewport,
        status: 'captured',
        path: `${route.replaceAll('/', '-')}-${viewport}.png`,
        observed: route.includes('id=')
          ? { storyId: route.match(/id=([^&]+)/)?.[1] }
          : route === FOUNDER_FUNNEL_ROUTE
            ? {
                state: 'founder-funnel-loaded',
                adminActivation: 17,
                description:
                  'Accounts created during the fixture window. Inspect underlying entities.',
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
      'apps/web/components/features/library-asset-share/LibraryAssetShareUrlCell.tsx',
      '/renders/surfaces/library-catalog',
    ],
    [
      'apps/web/lib/library/share-targets.ts',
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
        '/renders/surfaces/chat-tool-result',
        '/renders/surfaces/home-survey',
        '/renders/surfaces/library-catalog',
        '/renders/surfaces/library-documents',
        '/renders/surfaces/library-work',
        '/renders/surfaces/metadata-agent',
        '/renders/surfaces/presence-connections',
        '/renders/surfaces/referral-link',
        '/renders/surfaces/settings-connectors',
        '/renders/surfaces/task-recording-takes',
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
    'apps/web/app/api/library/approval-status/route.ts',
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

  it('routes the release audio panel to both audio detail and active upload captures', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/release/ReleaseAudioAssetPanel.tsx',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([
      '/renders/surfaces/library-work?capture=audio',
      '/renders/surfaces/library-work?capture=audio-upload',
    ]);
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

  it('requires the audio detail capture for the JOV-16717 change set', () => {
    const routing = routeChangedFiles([
      'apps/web/app/api/library/audio/confirm/route.ts',
      'apps/web/app/api/library/audio/snippet/route.ts',
      'apps/web/components/features/release/ReleaseAudioAssetPanel.stories.tsx',
      'apps/web/components/features/release/ReleaseAudioAssetPanel.tsx',
      'apps/web/lib/audio/match-release-audio.ts',
      'apps/web/lib/audio/resolve-release-recording.ts',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([
      '/renders/surfaces/library-work?capture=audio',
      '/renders/surfaces/library-work?capture=audio-upload',
    ]);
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
    'apps/web/app/app/(shell)/library/LibraryPageClient.tsx',
    'apps/web/app/app/(shell)/library/promotion/[releaseId]/PrivatePromotionForm.tsx',
  ])('photographs %s on the library page, not the Work fixture', file => {
    expect(routeChangedFiles([file])).toMatchObject({
      routes: ['/app/library'],
      review_status: 'advisory',
    });
  });

  it.each(['apps/web/app/app/(shell)/library/library-read.server.ts'])(
    'leaves %s, which Work does not paint, unsupported',
    file => {
      expect(routeChangedFiles([file])).toMatchObject({
        routes: [],
        review_status: 'unavailable',
        missingCoverage: [{ file, reason: 'unsupported-surface' }],
      });
    }
  );

  it('captures the document workspace and release picker in their respective fixtures', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
        'apps/web/app/app/(shell)/library/DocumentReleasePicker.tsx',
      ])
    ).toMatchObject({
      routes: [
        '/iframe.html?id=app-library-release-document-attachment--attached-draft&viewMode=story',
        '/renders/surfaces/library-documents',
      ],
      review_status: 'advisory',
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

describe('Shared dashboard view capture', () => {
  it('routes the public page and viewer state to the real share fixture', () => {
    const files = [
      'apps/web/app/api/views/[token]/route.ts',
      'apps/web/app/v/[token]/page.tsx',
      'apps/web/components/features/views/SharedViewPage.stories.tsx',
      'apps/web/components/features/views/SharedViewPage.tsx',
      'apps/web/lib/views/service.server.ts',
      'apps/web/lib/views/viewer-state.ts',
    ];
    expect(routeChangedFiles(files)).toMatchObject({
      routes: ['/v/screen-cert'],
      shouldReview: true,
      review_status: 'advisory',
    });
  });
});

describe('Missing surface coverage', () => {
  it('keeps unsupported native/admin coverage missing beside a valid homepage capture', async () => {
    const files = [
      'apps/ios/Jovie/ContactsView.swift',
      'apps/macos/Jovie/ContactsView.swift',
      'apps/web/app/(admin)/page.tsx',
      'apps/web/app/(home)/page.tsx',
    ];
    const routing = routeChangedFiles(files);
    expect(routing.routes).toEqual(['/']);
    expect(routing.missingCoverage.map(item => item.file)).toEqual(
      files.slice(0, 3)
    );
    const dir = await mkdtemp(join(tmpdir(), 'visual-missing-surface-'));
    try {
      await writeFile(join(dir, 'routing.json'), JSON.stringify(routing));
      await writeFile(
        join(dir, 'manifest.json'),
        JSON.stringify({ captures: [{ route: '/', status: 'captured' }] })
      );
      const result = evaluateVisualEvidence({
        artifactDir: dir,
        stages: { capture: 'success' },
      });
      expect(result.ok).toBe(false);
      expect(result.status).toBe('unavailable');
      expect(result.missingEvidence).toContain(
        `unsupported-surface:${files[0]}`
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

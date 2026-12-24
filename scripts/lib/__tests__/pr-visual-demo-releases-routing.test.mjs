import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('demo Work list surface route', () => {
  it.each([
    'apps/web/components/features/demo/DemoAuthShell.tsx',
    'apps/web/components/features/demo/DemoReleasesExperience.tsx',
    'apps/web/components/features/demo/mock-release-data.ts',
    'apps/web/components/features/demo/DemoShowcaseSurface.tsx',
    'apps/web/components/features/demo/showcase-surfaces.ts',
    'apps/web/lib/db/queries/analytics.ts',
    'apps/web/lib/discography/types.ts',
  ])('captures the releases showcase for %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain('/demo/showcase/releases');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

it.each([
  'apps/web/components/features/demo/demo-surface-fixtures.ts',
  'apps/web/components/features/demo/SettingsDemoHarness.tsx',
  'apps/web/components/features/dashboard/organisms/shopify/ShopifyStoreCard.tsx',
])('reviews the earnings showcase for %s', file => {
  const result = routeChangedFiles([file]);
  expect(result.shouldReview).toBe(true);
  expect(result.routes).toEqual(['/demo/showcase/earnings']);
  expect(result).not.toHaveProperty('missingCoverage');
});

describe('provider slot wheel visual route', () => {
  it.each([
    'components/features/release/ActionDial.tsx',
    'components/features/release/ActionDial.stories.tsx',
    'lib/dial/action-dial-chrome.tsx',
    'lib/dial/dial-engine.ts',
    'lib/dial/dial-layout.ts',
  ])('captures the actual picker for %s', file => {
    const result = routeChangedFiles([`apps/web/${file}`]);
    expect(result.routes).toEqual([
      '/iframe.html?id=release-actiondial--provider-picker&viewMode=story',
    ]);
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

describe('public release dial visual route', () => {
  it.each(['.tsx', '.stories.tsx'])(
    'captures the release reel for %s',
    extension => {
      const file = `apps/web/components/features/release/MusicServiceDial${extension}`;
      const result = routeChangedFiles([file]);
      expect(result.routes).toEqual([
        '/iframe.html?id=release-musicservicedial--three-services&viewMode=story',
      ]);
      expect(result).not.toHaveProperty('missingCoverage');
    }
  );
});

describe('dashboard nav surface route', () => {
  it.each([
    'apps/web/components/features/dashboard/dashboard-nav/config.ts',
    'apps/web/lib/app-shell/HeaderSearchFieldLazy.tsx',
    'apps/web/lib/app-shell/ConnectedTasksNavCount.tsx',
    'apps/web/lib/app-shell/withTasksCount.tsx',
    'apps/web/lib/app-shell/focus-primary-target.ts',
    'apps/web/lib/app-shell/primary-focus-registry.ts',
    'apps/web/lib/app-shell/useAppShellPrimaryFocus.ts',
    'apps/web/components/features/dashboard/dashboard-nav/NavSectionLabel.stories.tsx',
    'apps/web/components/features/dashboard/dashboard-nav/TasksNavCount.states.stories.tsx',
  ])('captures the loaded shell for %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain('/app/chat');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

describe('checkout success surface route', () => {
  it.each([
    'apps/web/app/billing/success/checkout-success-state.ts',
    'apps/web/app/billing/success/page.tsx',
    'apps/web/app/billing/success/use-checkout-confirmation.ts',
    'apps/web/app/api/billing/checkout-session/route.ts',
    'apps/web/lib/stripe/client.ts',
  ])('captures the billing receipt for %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain('/billing/success');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

describe('Person facts visual routing', () => {
  it('captures the demo fixture and recognizes the database schema as non-rendering', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/db/schema/creator-person-facts.ts',
        'apps/web/components/features/demo/mock-dashboard-data.ts',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/releases'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});

describe('screenshot scenario data', () => {
  it.each([
    'apps/web/lib/screenshots/dashboard-scenarios.ts',
    'apps/web/lib/screenshots/registry.ts',
    'apps/web/lib/screenshots/types.ts',
  ])('asks for no picture of %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.shouldReview).toBe(false);
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

const catalogFiles = [
  'apps/web/lib/discography/apple-music-import.ts',
  'apps/web/lib/discography/spotify-import.ts',
  'apps/web/lib/discography/spotify-release-identity.server.ts',
];

describe('discography visual routing', () => {
  it('recognizes the provider catalog ingest files as non-rendering', () => {
    expect(routeChangedFiles(catalogFiles)).toMatchObject({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
    });
  });

  it('still captures the homepage when a rendered route changes with ingest', () => {
    expect(
      routeChangedFiles([...catalogFiles, 'apps/web/app/(home)/page.tsx'])
    ).toMatchObject({ shouldReview: true, routes: ['/'] });
  });
});

describe('release rights visual routing', () => {
  const files = [
    'apps/web/lib/release-rights/plan.ts',
    'apps/web/lib/release-rights/plan.test.ts',
  ];

  it('recognizes the release rights planner as non-rendering', () => {
    expect(routeChangedFiles(files)).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
  });

  it('fails closed for unregistered UI beside the planner', () => {
    const file = 'apps/web/lib/release-rights/Preview.tsx';
    expect(routeChangedFiles([...files, file])).toMatchObject({
      shouldReview: true,
      review_status: 'unavailable',
      missingCoverage: [{ file, reason: 'unsupported-surface' }],
    });
  });
});

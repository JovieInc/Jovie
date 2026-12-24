import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '../../constants/routes';
import {
  assertAliasUsableResultUrl,
  assertHostedAliasRunCount,
  createAliasPhaseProbeConfig,
  createPageResult,
} from '../../scripts/performance-budgets-guard';
import {
  getEndUserPerfRouteById,
  getPrimaryTimingMetricName,
  getRouteResourceBudgets,
  getRouteTimingBudgets,
  type PerfMeasureMode,
  type PerfRouteDefinition,
  type PerfWarmupStrategy,
} from '../../scripts/performance-route-manifest';
import { SMOOTH_SURFACES } from '../../scripts/performance-smooth-manifest';

interface CreatorShellRouteExpectation {
  readonly id: string;
  readonly path: string;
  readonly measureMode: PerfMeasureMode;
  readonly warmupStrategy: PerfWarmupStrategy;
  readonly primaryMetric: string;
  readonly navTrigger?: string;
  readonly resolvesDynamicPath?: boolean;
}

const CREATOR_SHELL_SLICE_ROUTES = [
  {
    id: 'creator-chat',
    path: APP_ROUTES.CHAT,
    measureMode: 'page-load',
    warmupStrategy: 'authenticated-route',
    primaryMetric: 'skeleton-to-content',
  },
  {
    id: 'creator-chat-thread',
    path: '/app/chat/[id]',
    measureMode: 'page-load',
    warmupStrategy: 'authenticated-route',
    primaryMetric: 'skeleton-to-content',
    resolvesDynamicPath: true,
  },
  {
    id: 'creator-chat-nav',
    path: APP_ROUTES.CHAT,
    measureMode: 'warm-navigation',
    warmupStrategy: 'authenticated-shell',
    primaryMetric: 'warm-shell-response',
    navTrigger: `a[href="${APP_ROUTES.CHAT}"]`,
  },
  {
    id: 'creator-inbox-nav',
    path: APP_ROUTES.DASHBOARD,
    measureMode: 'warm-navigation',
    warmupStrategy: 'authenticated-shell',
    primaryMetric: 'warm-shell-response',
    navTrigger: '[data-navigation-item-id="home"]',
  },
  {
    id: 'creator-library',
    path: APP_ROUTES.LIBRARY,
    measureMode: 'warm-navigation',
    warmupStrategy: 'authenticated-shell',
    primaryMetric: 'warm-shell-response',
    navTrigger: `a[href="${APP_ROUTES.LIBRARY}"]`,
  },
  {
    id: 'creator-contacts',
    path: APP_ROUTES.CONTACTS_AUDIENCE,
    measureMode: 'warm-navigation',
    warmupStrategy: 'authenticated-shell',
    primaryMetric: 'warm-shell-response',
    navTrigger: `a[href="${APP_ROUTES.CONTACTS_AUDIENCE}"]`,
  },
  {
    id: 'creator-links',
    path: APP_ROUTES.CHAT_PROFILE_PANEL,
    measureMode: 'page-load',
    warmupStrategy: 'authenticated-route',
    primaryMetric: 'skeleton-to-content',
  },
  {
    id: 'creator-presence',
    path: APP_ROUTES.PRESENCE,
    measureMode: 'warm-navigation',
    warmupStrategy: 'authenticated-shell',
    primaryMetric: 'warm-shell-response',
    navTrigger: `a[href="${APP_ROUTES.PRESENCE}"]`,
  },
  {
    id: 'creator-calendar',
    path: APP_ROUTES.CALENDAR,
    measureMode: 'page-load',
    warmupStrategy: 'authenticated-route',
    primaryMetric: 'skeleton-to-content',
  },
  {
    id: 'creator-tasks',
    path: APP_ROUTES.TASKS,
    measureMode: 'page-load',
    warmupStrategy: 'authenticated-route',
    primaryMetric: 'skeleton-to-content',
  },
  {
    id: 'creator-audience',
    path: APP_ROUTES.AUDIENCE,
    measureMode: 'page-load',
    warmupStrategy: 'authenticated-route',
    primaryMetric: 'skeleton-to-content',
  },
  {
    id: 'creator-lyrics',
    path: `${APP_ROUTES.LYRICS}/[trackId]`,
    measureMode: 'page-load',
    warmupStrategy: 'authenticated-route',
    primaryMetric: 'first-contentful-paint',
    resolvesDynamicPath: true,
  },
] as const satisfies readonly CreatorShellRouteExpectation[];

const RELEASE_BUDGET_CREATOR_SHELL_ROUTE_IDS = [
  'creator-releases',
  'creator-library-cold',
  'creator-library',
  'creator-tasks',
  'creator-lyrics',
] as const;

const CANONICAL_SHELL_PERF_PAIRS = [
  {
    itemId: 'chat',
    coldRouteId: 'creator-chat',
    warmRouteId: 'creator-chat-nav',
  },
  {
    itemId: 'home',
    coldRouteId: 'creator-app-home',
    warmRouteId: 'creator-inbox-nav',
  },
] as const;

const CANONICAL_SHELL_ROUTE_LOAD_PAIRS = [
  {
    itemId: 'calendar',
    coldRouteId: 'creator-calendar-cold',
    routeLoadId: 'creator-calendar',
  },
] as const;

function requireRoute(id: string) {
  const route = getEndUserPerfRouteById(id);
  expect(route, `${id} should exist in the performance manifest`).toBeDefined();
  return route as PerfRouteDefinition;
}

function expectBudgetCoverage(route: PerfRouteDefinition) {
  expect(getRouteTimingBudgets(route).length).toBeGreaterThan(0);
  expect(
    getRouteResourceBudgets(route).map(entry => entry.resourceType)
  ).toEqual(expect.arrayContaining(['script', 'total']));
}

describe('performance route manifest shell slice coverage', () => {
  it.each([
    'public-profile-listen',
    'public-profile-music',
    'public-profile-subscribe',
    'public-profile-tip',
    'public-profile-tour',
    'public-profile-releases',
  ])('uses a usable-result contract for %s aliases', routeId => {
    const route = requireRoute(routeId);

    expect(route.aliasUsableResult).toBeDefined();
    expect(route.readySelectors.shell).toContain(
      '[data-testid="profile-header"]'
    );
    expect(route.readySelectors.shell).toContain(
      '[data-testid="profile-desktop-top-chrome"]'
    );
    expect(route.readySelectors.content).toContain(
      '[data-testid="profile-compact-shell"][data-interactive-ready="true"]'
    );
    expect(route.readySelectors.content).toContain(
      '[data-testid="profile-desktop-surface"][data-interactive-ready="true"]'
    );
    expect(getRouteTimingBudgets(route)).toContainEqual({
      metric: 'usable-alias-result',
      budget: 1000,
    });
    expect(getRouteTimingBudgets(route)).not.toContainEqual({
      metric: 'redirect-complete',
      budget: 100,
    });
  });

  it.each(CREATOR_SHELL_SLICE_ROUTES)(
    'defines $id with route, readiness, and budget coverage',
    expectation => {
      const route = requireRoute(expectation.id);

      expect(route.group).toBe('creator-shell');
      expect(route.surface).toBe('creator-app');
      expect(route.path).toBe(expectation.path);
      expect(route.requiresAuth).toBe(true);
      expect(route.seedProfile).toBe('active-user');
      expect(route.measureMode).toBe(expectation.measureMode);
      expect(route.warmupStrategy).toBe(expectation.warmupStrategy);
      expect(route.readySelectors.content?.length ?? 0).toBeGreaterThan(0);
      expect(getPrimaryTimingMetricName(route)).toBe(expectation.primaryMetric);
      expectBudgetCoverage(route);

      if ('navTrigger' in expectation) {
        expect(route.readySelectors.navTrigger).toContain(
          expectation.navTrigger
        );
      }

      if ('resolvesDynamicPath' in expectation) {
        expect(route.resolvePath).toEqual(expect.any(Function));
      }
    }
  );

  it('keeps Slice 0 shell routes on the same resource budgets as releases', () => {
    const releases = requireRoute('creator-releases');
    const releaseResourceBudgets = getRouteResourceBudgets(releases);

    for (const routeId of RELEASE_BUDGET_CREATOR_SHELL_ROUTE_IDS) {
      const route = requireRoute(routeId);
      expect(getRouteResourceBudgets(route)).toEqual(releaseResourceBudgets);
    }
  });

  it.each(CANONICAL_SHELL_PERF_PAIRS)(
    'measures $itemId with both cold-load and warm-navigation routes',
    expectation => {
      const coldRoute = requireRoute(expectation.coldRouteId);
      const warmRoute = requireRoute(expectation.warmRouteId);

      expect(coldRoute.path).toBe(warmRoute.path);
      expect(coldRoute.measureMode).toBe('page-load');
      expect(coldRoute.warmupStrategy).toBe('authenticated-route');
      expect(warmRoute.measureMode).toBe('warm-navigation');
      expect(warmRoute.warmupStrategy).toBe('authenticated-shell');
      expect(warmRoute.navigationItemId).toBe(expectation.itemId);
      expectBudgetCoverage(coldRoute);
      expectBudgetCoverage(warmRoute);
    }
  );

  it.each(CANONICAL_SHELL_ROUTE_LOAD_PAIRS)(
    'measures $itemId with a documented route-load instead of desktop warm-nav',
    expectation => {
      const coldRoute = requireRoute(expectation.coldRouteId);
      const routeLoad = requireRoute(expectation.routeLoadId);

      expect(coldRoute.path).toBe(routeLoad.path);
      expect(coldRoute.measureMode).toBe('page-load');
      expect(routeLoad.measureMode).toBe('page-load');
      expect(routeLoad.warmupStrategy).toBe('authenticated-route');
      expect(routeLoad.navigationItemId).toBe(expectation.itemId);
      expect(routeLoad.readySelectors.navTrigger).toBeUndefined();
      expect(routeLoad.warmNavigationStartPath).toBeUndefined();
      expectBudgetCoverage(coldRoute);
      expectBudgetCoverage(routeLoad);
    }
  );

  it('uses real profile-rail content rather than its skeleton as readiness', () => {
    const profileRail = requireRoute('creator-profile-rail');

    expect(profileRail.readySelectors.content).toEqual([
      '[data-testid="profile-contact-sidebar"]',
    ]);
    expect(profileRail.readySelectors.content).not.toContain(
      '[data-testid="profile-contact-sidebar-skeleton"]'
    );
  });
});

const aliasGuardRoute = getEndUserPerfRouteById('public-profile-listen');

if (!aliasGuardRoute) {
  throw new Error('public-profile-listen route is required');
}

function aliasGuardSample(usableAliasResult: number) {
  return {
    finalUrl: 'https://jov.ie/dualipa?mode=listen',
    resolvedPath: '/dualipa/listen',
    resourceValues: { font: 0, image: 0, script: 0, stylesheet: 0, total: 0 },
    timingValues: {
      'cumulative-layout-shift': 0,
      'first-contentful-paint': 0,
      'first-input-delay': 0,
      'interactive-shell-ready': 0,
      'largest-contentful-paint': 0,
      'redirect-complete': 0,
      'skeleton-to-content': 0,
      'time-to-first-byte': 0,
      'usable-alias-result': usableAliasResult,
      'warm-shell-response': 0,
    },
  } as const;
}

describe('audience readiness markers', () => {
  const AUDIENCE_READY_SELECTOR = '[data-testid="audience-overview"]';
  const audienceOverviewSource = readFileSync(
    path.resolve(
      __dirname,
      '../../components/features/dashboard/audience/AudienceOverview.tsx'
    ),
    'utf8'
  );

  it('waits for the marker the default Audience view renders', () => {
    expect(audienceOverviewSource).toContain("data-testid='audience-overview'");
  });

  it.each(['creator-contacts', 'creator-audience'])(
    '%s waits for the Audience overview',
    routeId => {
      expect(requireRoute(routeId).readySelectors.content).toEqual([
        AUDIENCE_READY_SELECTOR,
      ]);
    }
  );

  it('the smooth Audience surface waits for the Audience overview', () => {
    const surface = SMOOTH_SURFACES.find(entry => entry.id === 'audience');
    expect(surface?.interactionSelector).toBe(AUDIENCE_READY_SELECTOR);
  });
});

describe('public-profile alias usable-result guard', () => {
  it('builds a destination-scoped browser probe before navigation', () => {
    const config = createAliasPhaseProbeConfig(
      aliasGuardRoute,
      '/dualipa/listen',
      'sample-key'
    );

    expect(config).toEqual({
      contentSelectors: [
        '[data-testid="profile-compact-shell"][data-interactive-ready="true"]',
        '[data-testid="profile-desktop-surface"][data-interactive-ready="true"]',
      ],
      destinationSelectors: [
        '[data-testid="profile-primary-tab-releases"]',
        '[data-testid="profile-primary-tab-listen"]',
      ],
      expectedPaths: ['/dualipa?mode=listen'],
      sampleKey: 'sample-key',
      shellSelectors: [
        '[data-testid="profile-header"]',
        '[data-testid="profile-desktop-top-chrome"]',
      ],
    });
  });

  it('rejects same-path results on a different origin', () => {
    expect(() =>
      assertAliasUsableResultUrl(
        'https://jov.ie',
        aliasGuardRoute,
        '/dualipa/listen',
        'https://evil.example/dualipa?mode=listen'
      )
    ).toThrow(/left the configured origin/);
  });

  it('rejects canonical destinations with wrong or extra query parameters', () => {
    for (const url of [
      'https://jov.ie/dualipa?mode=pay',
      'https://jov.ie/dualipa?mode=listen&utm_source=test',
    ]) {
      expect(() =>
        assertAliasUsableResultUrl(
          'https://jov.ie',
          aliasGuardRoute,
          '/dualipa/listen',
          url
        )
      ).toThrow(/expected/);
    }
  });

  it('structurally requires the interactive shell and mode affordance', () => {
    expect(aliasGuardRoute.readySelectors.content).toContain(
      '[data-testid="profile-compact-shell"][data-interactive-ready="true"]'
    );
    expect(aliasGuardRoute.readySelectors.content).toContain(
      '[data-testid="profile-desktop-surface"][data-interactive-ready="true"]'
    );
    expect(aliasGuardRoute.readySelectors.shell).toContain(
      '[data-testid="profile-header"]'
    );
    expect(aliasGuardRoute.readySelectors.shell).toContain(
      '[data-testid="profile-desktop-top-chrome"]'
    );
    expect(aliasGuardRoute.aliasUsableResult?.destinationAffordances).toContain(
      '[data-testid="profile-primary-tab-listen"]'
    );
  });

  it.each(['public-profile-subscribe', 'public-profile-tip'])(
    'keeps a desktop-visible destination affordance for %s',
    routeId => {
      const route = requireRoute(routeId);
      const affordances = route.aliasUsableResult?.destinationAffordances;

      // The compact affordance stays first-class on the compact surface.
      if (routeId === 'public-profile-subscribe') {
        expect(affordances).toContain(
          '[data-testid="profile-primary-tab-subscribe"]'
        );
        expect(affordances).toContain(
          '[data-testid="profile-desktop-get-updates"]'
        );
      } else {
        expect(affordances).toContain(
          '[data-testid="profile-mode-drawer-pay"]'
        );
        expect(affordances).toContain(
          '[data-testid="profile-desktop-open-payments"]'
        );
      }
    }
  );

  it('fails a slow max sample even when the usable-result median passes', () => {
    const result = createPageResult(
      aliasGuardRoute,
      '/dualipa/listen',
      [
        aliasGuardSample(900),
        aliasGuardSample(950),
        aliasGuardSample(1000),
        aliasGuardSample(1100),
        aliasGuardSample(1501),
      ],
      false
    );

    expect(result.rawTimings['usable-alias-result']).toBe(1000);
    expect(result.timings).toContainEqual(
      expect.objectContaining({
        name: 'usable-alias-result-max',
        passed: false,
      })
    );
    expect(result.terminalStatus).toBe('fail');
  });

  it.each([1, 3, 4, 5, 6, 19, 21])('rejects hosted alias runs of %s', runs => {
    expect(() =>
      assertHostedAliasRunCount(aliasGuardRoute, runs, false)
    ).toThrow(/exactly 20 fresh browser-context runs/);
  });

  it('accepts the escalated 20-run tail-estimator floor in hosted mode', () => {
    expect(() =>
      assertHostedAliasRunCount(aliasGuardRoute, 20, false)
    ).not.toThrow();
  });

  it('keeps dev mode free of the hosted alias run floor', () => {
    expect(() =>
      assertHostedAliasRunCount(aliasGuardRoute, 5, true)
    ).not.toThrow();
  });

  it('estimates the alias tail with the nearest-rank p95 instead of the worst sample', () => {
    // 20 samples, one cold-start outlier at 2216ms: the p95 (19th of 20) is
    // 980ms and passes, while the old max-of-5 estimator fails on the same
    // distribution whenever the outlier lands in a 5-sample window.
    const samples = Array.from({ length: 20 }, (_, i) =>
      aliasGuardSample(i < 19 ? 600 + i * 20 : 2216)
    );
    const result = createPageResult(
      aliasGuardRoute,
      '/dualipa/listen',
      samples,
      false
    );
    expect(result.rawTimings['usable-alias-result']).toBe(800);
    expect(result.timings).toContainEqual(
      expect.objectContaining({
        name: 'usable-alias-result-max',
        measured: 960,
        passed: true,
      })
    );
  });

  it('still fails a systematic tail regression: two outliers decide the p95', () => {
    const samples = Array.from({ length: 20 }, (_, i) =>
      aliasGuardSample(i < 18 ? 600 + i * 20 : 1600 + i)
    );
    const result = createPageResult(
      aliasGuardRoute,
      '/dualipa/listen',
      samples,
      false
    );
    expect(result.timings).toContainEqual(
      expect.objectContaining({
        name: 'usable-alias-result-max',
        passed: false,
      })
    );
    expect(result.terminalStatus).toBe('fail');
  });
});

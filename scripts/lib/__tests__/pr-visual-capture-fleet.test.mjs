import assert from 'node:assert/strict';
import test from 'node:test';
import { FLEET_AGENTS_CAPTURE_ROUTE } from '../../../.github/scripts/pr-visual-app-fixture-files.mjs';
import {
  captureAuthPersona,
  FLEET_CAPTURE_ROUTES,
  fleetCaptureAssertion,
  hasFleetCaptureState,
  prepareFleetCapture,
} from '../../../.github/scripts/pr-visual-capture-fleet.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';

function fixture(options = {}) {
  const events = [];
  let selected = false;
  let closed = false;
  const locator = path => ({
    filter: () => locator(path),
    first: () => locator(path),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, { name } = {}) =>
      locator(`${path}/${role}:${name ?? ''}`),
    getByText: text => locator(`${path}/text:${text}`),
    locator: selector => locator(`${path}/${selector}`),
    count: async () => {
      if (path.includes('drawer-header-close'))
        return options.mobile && !closed ? 1 : 0;
      if (path.includes('text:Unknown') && options.fabricatedActivity) return 0;
      return options.empty ? 0 : 2;
    },
    evaluateAll: async () =>
      Array.from({ length: options.empty ? 0 : 2 }, () => ({
        state: options.readiness ?? 'unverified',
        label: options.readinessLabel ?? 'Unverified',
      })),
    getAttribute: async name => {
      if (name === 'data-source-status')
        return options.sourceStatus ?? 'unavailable';
      if (name === 'data-testid') return 'fleet-agent-row-summer';
      if (name === 'data-fleet-readiness')
        return options.railReadiness ?? 'unverified';
      if (name === 'href')
        return options.agentsHref ?? FLEET_CAPTURE_ROUTES.agents;
      throw new Error(`Unexpected attribute: ${name}`);
    },
    innerText: async () => 'Summer',
    inputValue: async () => (options.mismatchedRail ? 'Tim' : 'Summer'),
    click: async () => {
      if (path.includes('drawer-header-close')) closed = true;
      else {
        if (options.mobile && !closed)
          throw new Error('Mobile rail still covers table');
        selected = true;
      }
      events.push(path);
    },
    waitFor: async ({ state }) => {
      if (options.unauthenticated && path.includes('admin-agents-page'))
        throw new Error('Admin page not rendered');
      if (state === 'hidden' && !closed) throw new Error('Rail did not close');
      if (
        path.includes('data-rail-phase="open"') &&
        (!selected || options.openingRail)
      )
        throw new Error('Selected rail is not open');
      events.push(path);
    },
    title: async () => options.title ?? 'System map | Ovie',
  });
  return { page: locator('page'), events };
}

test('the exact Agents, Operations and System sources select their actual admin pages', () => {
  const result = routeChangedFiles([
    'apps/web/app/app/(shell)/admin/agents/page.tsx',
    'apps/web/app/app/(shell)/admin/operations/page.tsx',
    'apps/web/app/app/(shell)/admin/system/page.tsx',
    'apps/web/lib/ovie/fleet-agents.ts',
    'apps/web/components/organisms/operator-navigation.ts',
    ...['FleetAgentRail', 'OvieFleetAgentsWorkspace'].flatMap(name =>
      ['tsx', 'stories.tsx'].map(
        extension =>
          `apps/web/components/features/admin/fleet-agents/${name}.${extension}`
      )
    ),
  ]);
  assert.deepEqual(result.routes, Object.values(FLEET_CAPTURE_ROUTES));
  assert.equal(result.missingCoverage, undefined);
  assert.equal(result.routes.length * 2, 6);
  const neighbor =
    'apps/web/components/features/admin/fleet-agents/FutureAgentControls.tsx';
  assert.deepEqual(routeChangedFiles([neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('only explicitly supported fleet routes request the existing admin persona', () => {
  for (const route of Object.values(FLEET_CAPTURE_ROUTES))
    assert.equal(captureAuthPersona(route), 'admin');
  for (const route of [
    '/app/chat',
    '/app/contacts',
    '/app/ov/unmapped',
    '/',
    FLEET_AGENTS_CAPTURE_ROUTE,
  ])
    assert.equal(captureAuthPersona(route), 'creator-ready');
});

test('the supplemental fixture maps only itself and remains covered by registry edits', () => {
  assert.deepEqual(
    routeChangedFiles(['apps/web/lib/screen-cert/FleetAgentsRenderFixture.tsx'])
      .routes,
    [FLEET_AGENTS_CAPTURE_ROUTE]
  );
  assert.ok(
    routeChangedFiles([
      'apps/web/lib/screen-cert/app-render-surfaces.ts',
    ]).routes.includes(FLEET_AGENTS_CAPTURE_ROUTE)
  );
  const neighbor = 'apps/web/lib/screen-cert/FutureFleetControl.tsx';
  assert.deepEqual(routeChangedFiles([neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('the supplemental roster requires truthful table state and cannot certify a live route', async () => {
  const observed = await prepareFleetCapture(
    fixture({ sourceStatus: 'unknown' }).page,
    FLEET_AGENTS_CAPTURE_ROUTE
  );
  assert.deepEqual(observed, {
    state: 'fleet-agents-roster-fixture',
    rowCount: 2,
    readiness: 'unverified',
    sourceStatus: 'unknown',
    presentationOnly: true,
  });
  assert.equal(
    hasFleetCaptureState(FLEET_AGENTS_CAPTURE_ROUTE, observed),
    true
  );
  assert.equal(
    fleetCaptureAssertion(observed.state).action,
    'assert-supplemental-fleet-roster'
  );
  assert.equal(
    hasFleetCaptureState(FLEET_CAPTURE_ROUTES.agents, observed),
    false
  );
  assert.equal(
    hasFleetCaptureState(FLEET_AGENTS_CAPTURE_ROUTE, undefined),
    false
  );
  for (const options of [
    { empty: true },
    { readiness: 'ready' },
    { readinessLabel: 'Ready' },
    { sourceStatus: 'ok' },
    { fabricatedActivity: true },
  ])
    await assert.rejects(
      prepareFleetCapture(
        fixture({ sourceStatus: 'unknown', ...options }).page,
        FLEET_AGENTS_CAPTURE_ROUTE
      )
    );
  const capture = {
    route: FLEET_AGENTS_CAPTURE_ROUTE,
    viewport: 'desktop',
    status: 'captured',
    path: 'fixture.png',
  };
  const manifest = {
    routes: [capture.route],
    viewports: { desktop: {} },
    captures: [capture],
  };
  assert.equal(validateCaptureManifest(manifest).ok, false);
  capture.observed = observed;
  assert.equal(validateCaptureManifest(manifest).ok, true);
});

test('Agents verifies the actual table and settled matching rail on desktop and phone', async () => {
  for (const mobile of [false, true]) {
    const { page, events } = fixture({ mobile });
    const observed = await prepareFleetCapture(
      page,
      FLEET_CAPTURE_ROUTES.agents
    );
    assert.deepEqual(observed, {
      state: 'fleet-agents-selected-detail',
      rowCount: 2,
      selectedAgent: 'summer',
      readiness: 'unverified',
      sourceStatus: 'unavailable',
      presentationOnly: true,
    });
    assert.equal(
      hasFleetCaptureState(FLEET_CAPTURE_ROUTES.agents, observed),
      true
    );
    assert.equal(
      fleetCaptureAssertion(observed.state).action,
      'assert-actual-fleet-presentation'
    );
    assert.ok(events.some(event => event.includes('data-rail-phase="open"')));
    assert.ok(events.some(event => event.includes('text:summer')));
    if (mobile)
      assert.ok(events.some(event => event.includes('drawer-header-close')));
  }
});

test('Agents rejects unauthenticated, empty, misleading and mismatched presentations', async () => {
  for (const options of [
    { unauthenticated: true },
    { empty: true },
    { readiness: 'ready' },
    { readinessLabel: 'Ready' },
    { sourceStatus: 'unknown' },
    { fabricatedActivity: true },
    { mismatchedRail: true },
    { railReadiness: 'ready' },
    { openingRail: true },
  ])
    await assert.rejects(
      prepareFleetCapture(fixture(options).page, FLEET_CAPTURE_ROUTES.agents)
    );
});

test('Operations proves its real Agents link and System proves the renamed roster', async () => {
  for (const route of [
    FLEET_CAPTURE_ROUTES.operations,
    FLEET_CAPTURE_ROUTES.system,
  ]) {
    const observed = await prepareFleetCapture(fixture().page, route);
    assert.equal(hasFleetCaptureState(route, observed), true);
  }
  await assert.rejects(
    prepareFleetCapture(
      fixture({ agentsHref: '/app/ov/system' }).page,
      FLEET_CAPTURE_ROUTES.operations
    )
  );
  await assert.rejects(
    prepareFleetCapture(
      fixture({ title: 'Agents | Ovie' }).page,
      FLEET_CAPTURE_ROUTES.system
    )
  );
  await assert.rejects(
    prepareFleetCapture(
      fixture({ empty: true }).page,
      FLEET_CAPTURE_ROUTES.system
    )
  );
  assert.equal(
    await prepareFleetCapture(fixture().page, '/app/ov/unmapped'),
    null
  );
});

test('a captured PNG alone cannot certify any fleet state', async () => {
  const routes = Object.values(FLEET_CAPTURE_ROUTES);
  const captures = routes.map(route => ({
    route,
    viewport: 'desktop',
    status: 'captured',
    path: 'capture.png',
  }));
  const manifest = { routes, viewports: { desktop: {} }, captures };
  assert.equal(validateCaptureManifest(manifest).ok, false);
  for (const capture of captures)
    capture.observed = await prepareFleetCapture(fixture().page, capture.route);
  assert.equal(validateCaptureManifest(manifest).ok, true);
  captures[0].observed.readiness = 'ready';
  assert.equal(validateCaptureManifest(manifest).ok, false);
});

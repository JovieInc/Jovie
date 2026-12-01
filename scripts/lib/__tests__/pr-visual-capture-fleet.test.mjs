import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureAuthPersona,
  FLEET_CAPTURE_ROUTES,
  fleetCaptureAssertion,
  hasFleetCaptureState,
  installFleetCapture,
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
    getByRole: (
      role,
      /** @type {{ name?: string | RegExp }} */
      { name } = {}
    ) => locator(`${path}/${role}:${name ?? ''}`),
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
    'apps/web/lib/ovie/privacy-lock/server.ts',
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
    '/renders/surfaces/fleet-agents',
  ])
    assert.equal(captureAuthPersona(route), 'creator-ready');
});

test('Fleet seeds only the exact GET sidebar read for its three actual routes', async () => {
  const origin = 'http://127.0.0.1:3100';
  for (const route of Object.values(FLEET_CAPTURE_ROUTES)) {
    const registrations = [];
    const actions = [];
    const page = {
      route: async (matches, handle) => registrations.push({ matches, handle }),
    };
    await installFleetCapture(page, route, origin, actions);
    assert.equal(registrations.length, 1);
    assert.deepEqual(actions, ['fixture-empty-ovie-sidebar-lists']);
    const [registration] = registrations;
    assert.equal(
      registration.matches(new URL(`${origin}/api/admin/ov-lists`)),
      true
    );
    for (const url of [
      `${origin}/api/admin/ov-lists/other`,
      `${origin}/api/admin/ov-lists?scope=other`,
      `${origin}/api/admin/other`,
      'https://example.com/api/admin/ov-lists',
    ])
      assert.equal(registration.matches(new URL(url)), false);
    for (const method of ['GET', 'POST', 'DELETE']) {
      let response;
      let fellThrough = false;
      await registration.handle({
        request: () => ({ method: () => method }),
        fulfill: async value => {
          response = value;
        },
        fallback: async () => {
          fellThrough = true;
        },
      });
      assert.equal(fellThrough, method !== 'GET');
      assert.deepEqual(
        response,
        method === 'GET' ? { json: { lists: [], smartViews: [] } } : undefined
      );
    }
  }
  await installFleetCapture(
    { route: () => assert.fail('unexpected interception') },
    '/app/ov/unmapped',
    origin
  );
});

test('a retired static roster cannot substitute for actual Agents evidence', () => {
  const retiredFile = 'apps/web/lib/screen-cert/FleetAgentsRenderFixture.tsx';
  assert.deepEqual(routeChangedFiles([retiredFile]).missingCoverage, [
    { file: retiredFile, reason: 'unsupported-surface' },
  ]);
  const observed = {
    state: 'fleet-agents-roster-fixture',
    rowCount: 2,
    readiness: 'unverified',
    sourceStatus: 'unknown',
    presentationOnly: true,
  };
  assert.equal(
    hasFleetCaptureState(FLEET_CAPTURE_ROUTES.agents, observed),
    false
  );
  assert.equal(
    validateCaptureManifest({
      routes: [FLEET_CAPTURE_ROUTES.agents],
      viewports: { desktop: {} },
      captures: [
        {
          route: FLEET_CAPTURE_ROUTES.agents,
          viewport: 'desktop',
          status: 'captured',
          path: 'fixture.png',
          observed,
        },
      ],
    }).ok,
    false
  );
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
      fleetCaptureAssertion().action,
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
  const captures = routes.flatMap(route =>
    ['desktop', 'mobile'].map(viewport => ({
      route,
      viewport,
      status: 'captured',
      path: `${viewport}.png`,
    }))
  );
  assert.equal(captures.length, 6);
  const manifest = { routes, viewports: { desktop: {}, mobile: {} }, captures };
  assert.equal(validateCaptureManifest(manifest).ok, false);
  const observedCaptures = await Promise.all(
    captures.map(async capture => ({
      ...capture,
      observed: await prepareFleetCapture(fixture().page, capture.route),
    }))
  );
  const observedManifest = { ...manifest, captures: observedCaptures };
  assert.equal(validateCaptureManifest(observedManifest).ok, true);
  const [first, ...rest] = observedCaptures;
  const fabricatedCaptures = [
    { ...first, observed: { ...first.observed, readiness: 'ready' } },
    ...rest,
  ];
  assert.equal(
    validateCaptureManifest({
      ...observedManifest,
      captures: fabricatedCaptures,
    }).ok,
    false
  );
});

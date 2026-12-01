export const FLEET_CAPTURE_ROUTES = Object.freeze({
  agents: '/app/ov/agents',
  operations: '/app/ov/operations',
  system: '/app/ov/system',
});

const { agents, operations, system } = FLEET_CAPTURE_ROUTES;
const FILE_ROUTES = new Map([
  ['apps/web/app/app/(shell)/admin/agents/page.tsx', agents],
  ['apps/web/lib/ovie/fleet-agents.ts', agents],
  ['apps/web/components/organisms/operator-navigation.ts', agents],
  ...['FleetAgentRail', 'OvieFleetAgentsWorkspace'].flatMap(name =>
    ['tsx', 'stories.tsx'].map(extension => [
      `apps/web/components/features/admin/fleet-agents/${name}.${extension}`,
      agents,
    ])
  ),
  ['apps/web/app/app/(shell)/admin/operations/page.tsx', operations],
  ['apps/web/app/app/(shell)/admin/system/page.tsx', system],
]);

/** Exact owned surfaces only; unknown operator neighbors still fail coverage. */
export function fleetCaptureRoute(file) {
  return FILE_ROUTES.get(file) ?? null;
}

/** Uses the existing gated admin persona, without broadening app authorization. */
export function captureAuthPersona(route) {
  return Object.values(FLEET_CAPTURE_ROUTES).includes(route)
    ? 'admin'
    : 'creator-ready';
}

/** Keep supplemental presentation claims distinct from actual route evidence. */
export function fleetCaptureAssertion(state) {
  return state === 'fleet-agents-roster-fixture'
    ? {
        action: 'assert-supplemental-fleet-roster',
        expectedOutcome:
          'Supplemental roster fixture renders Unverified readiness and Unknown activity; actual-route evidence remains separate.',
      }
    : {
        action: 'assert-actual-fleet-presentation',
        expectedOutcome:
          'Actual fleet route renders its verified page state; Agent readiness remains explicitly unverified.',
      };
}

const visible = locator => locator.filter({ visible: true }).first();

async function readAgentTable(root, timeout) {
  const table = visible(root.getByRole('table'));
  await table.waitFor({ state: 'visible', timeout });
  const rows = table.locator('tbody tr[data-testid^="fleet-agent-row-"]');
  await rows.first().waitFor({ state: 'visible', timeout });
  const rowCount = await rows.count();
  const readiness = await table
    .locator('[data-fleet-readiness]')
    .evaluateAll(elements =>
      elements.map(element => ({
        state: element.getAttribute('data-fleet-readiness'),
        label: element.textContent?.trim(),
      }))
    );
  if (
    !rowCount ||
    readiness.length !== rowCount ||
    readiness.some(
      value => value.state !== 'unverified' || value.label !== 'Unverified'
    )
  )
    throw new Error(
      'Agents table must not infer readiness from roster activity'
    );
  return { table, rows, rowCount };
}

async function prepareRosterFixture(page, timeout) {
  const root = visible(page.getByTestId('fleet-agents-render-fixture'));
  await root.waitFor({ state: 'visible', timeout });
  const { table, rowCount } = await readAgentTable(root, timeout);
  const sourceStatus = await root
    .getByTestId('fleet-agent-observation')
    .getAttribute('data-source-status');
  if (
    sourceStatus !== 'unknown' ||
    (await table.getByText('Unknown', { exact: true }).count()) !== rowCount
  )
    throw new Error('The roster fixture cannot claim observed room activity');
  return {
    state: 'fleet-agents-roster-fixture',
    rowCount,
    readiness: 'unverified',
    sourceStatus,
    presentationOnly: true,
  };
}

async function prepareAgents(page, timeout) {
  const root = visible(page.getByTestId('admin-agents-page'));
  await root.waitFor({ state: 'visible', timeout });
  // The initially selected rail overlays the table on phone. Exercise the
  // actual dismissal before selecting a row, rather than clicking through it.
  const initialRail = visible(page.getByTestId('fleet-agent-rail'));
  await initialRail.waitFor({ state: 'visible', timeout });
  const close = visible(initialRail.getByTestId('drawer-header-close'));
  if (await close.count()) {
    await close.click({ timeout });
    await initialRail.waitFor({ state: 'hidden', timeout });
  }
  const { table, rows, rowCount } = await readAgentTable(root, timeout);

  const observation = visible(page.getByTestId('fleet-agent-observation'));
  const sourceStatus = await observation.getAttribute('data-source-status');
  if (!['ok', 'unavailable'].includes(sourceStatus))
    throw new Error('Agents did not expose its room source status');
  if (
    sourceStatus === 'unavailable' &&
    (await table.getByText('Unknown', { exact: true }).count()) !== rowCount
  )
    throw new Error('Unavailable room activity must remain unknown');
  const row = rows.first();
  const selectedAgent = (await row.getAttribute('data-testid'))?.replace(
    /^fleet-agent-row-/,
    ''
  );
  if (!selectedAgent) throw new Error('Agents row has no source identity');
  const selectedName = (
    await row.getByTestId('fleet-agent-name').innerText()
  ).trim();
  await row.click({ timeout });
  const rail = visible(
    page.locator('[data-testid="fleet-agent-rail"][data-rail-phase="open"]')
  );
  await rail.waitFor({ state: 'visible', timeout });
  await visible(rail.getByText(selectedAgent, { exact: true })).waitFor({
    state: 'visible',
    timeout,
  });
  if (
    (await rail.getByTestId('fleet-agent-display-name').inputValue()) !==
      selectedName ||
    (await rail
      .getByTestId('fleet-agent-readiness')
      .getAttribute('data-fleet-readiness')) !== 'unverified'
  )
    throw new Error('Agents detail does not match the selected unverified row');
  return {
    state: 'fleet-agents-selected-detail',
    rowCount,
    selectedAgent,
    readiness: 'unverified',
    sourceStatus,
    presentationOnly: true,
  };
}

export async function prepareFleetCapture(page, route, timeout = 30_000) {
  if (route === FLEET_AGENTS_CAPTURE_ROUTE)
    return prepareRosterFixture(page, timeout);
  if (route === agents) return prepareAgents(page, timeout);
  if (route === operations) {
    const root = visible(page.getByTestId('founder-operations-page'));
    await root.waitFor({ state: 'visible', timeout });
    const link = visible(
      root
        .getByRole('navigation', { name: 'Related Operations' })
        .getByRole('link', { name: /^Agents/ })
    );
    await link.waitFor({ state: 'visible', timeout });
    const agentsHref = await link.getAttribute('href');
    if (agentsHref !== agents)
      throw new Error('Fleet link did not target Agents');
    return {
      state: 'fleet-operations-agents-link',
      agentsHref,
      presentationOnly: true,
    };
  }
  if (route === system) {
    const root = visible(page.getByTestId('admin-system-page'));
    await root.waitFor({ state: 'visible', timeout });
    const roster = visible(root.getByTestId('agent-roster'));
    await roster.waitFor({ state: 'visible', timeout });
    const rowCount = await roster.getByTestId('agent-room-agent').count();
    const title = await page.title();
    if (!rowCount || !title.includes('System map'))
      throw new Error('System map did not render its titled roster');
    return {
      state: 'fleet-system-map-roster',
      rowCount,
      title,
      presentationOnly: true,
    };
  }
  return null;
}

export function hasFleetCaptureState(route, observed) {
  if (route === FLEET_AGENTS_CAPTURE_ROUTE)
    return (
      observed?.state === 'fleet-agents-roster-fixture' &&
      Number.isInteger(observed.rowCount) &&
      observed.rowCount > 0 &&
      observed.readiness === 'unverified' &&
      observed.sourceStatus === 'unknown' &&
      observed.presentationOnly === true
    );
  if (route === agents)
    return (
      observed?.state === 'fleet-agents-selected-detail' &&
      Number.isInteger(observed.rowCount) &&
      observed.rowCount > 0 &&
      typeof observed.selectedAgent === 'string' &&
      observed.selectedAgent.trim().length > 0 &&
      observed.readiness === 'unverified' &&
      ['ok', 'unavailable'].includes(observed.sourceStatus)
    );
  if (route === operations)
    return (
      observed?.state === 'fleet-operations-agents-link' &&
      observed.agentsHref === agents
    );
  if (route === system)
    return (
      observed?.state === 'fleet-system-map-roster' &&
      Number.isInteger(observed.rowCount) &&
      observed.rowCount > 0 &&
      typeof observed.title === 'string' &&
      observed.title.includes('System map')
    );
  return true;
}

import { FLEET_AGENTS_CAPTURE_ROUTE } from './pr-visual-app-fixture-files.mjs';

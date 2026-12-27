import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ACCOUNT_CAPTURE_ROUTE,
  routeChangedFiles,
} from './pr-visual-capture-surfaces.mjs';

const AUTHENTICATED_SHELL_WAIT_MS = 30_000;
const NEW_CHAT_EMPTY_WAIT_MS = 15_000;
const HYDRATION_POLL_MS = 50;
/** Settings routes whose exact loaded section proves the page. */
const SETTINGS_SECTIONS = new Map([
  ['/app/settings/usage', { id: 'usage', title: /^Usage stats$/ }],
  [
    '/app/settings/audience',
    { id: 'audience-tracking', title: /^Audience & tracking$/ },
  ],
]);
const visible = locator => locator.filter({ visible: true });

function authenticatedShell(page, route) {
  // Settings has no dashboard header. Require the exact loaded section
  // for each supported route, never the generic Settings placeholder.
  const settings = page.getByTestId('settings-shell-content');
  let header = page.locator('[data-testid="dashboard-header"]');
  if (route === ACCOUNT_CAPTURE_ROUTE) {
    header = settings
      .locator('section[id="account"]')
      .locator('h1')
      .filter({ hasText: /^Account$/ });
  } else if (SETTINGS_SECTIONS.has(route)) {
    const { id, title } = SETTINGS_SECTIONS.get(route);
    header = settings
      .locator(`section[id="${id}"]`)
      .locator('h1')
      .filter({ hasText: title });
  }
  // AppShellFrame deliberately omits this marker from streamed placeholders.
  // Scope the header and navigation to the same visible, live frame.
  const frame = visible(page.locator('[data-app-shell-frame="true"]')).filter({
    has: visible(header),
  });
  const desktop = frame.locator('[data-sidebar="sidebar"]').locator('a[href]');
  // Account replaces the phone tab bar with one route back to Profile.
  // Require that exact link in the loaded Settings surface for this route.
  const mobile =
    route === ACCOUNT_CAPTURE_ROUTE
      ? frame
          .getByTestId('settings-shell-content')
          .locator('a[href="/app/presence"]')
          .and(page.locator('a[aria-label="Back To Profile"]'))
      : frame
          .locator('[data-mobile-navigation="true"]')
          .locator('nav[aria-label="Dashboard Tabs"]')
          .locator('a[href]');
  const operatorMobile = frame
    .and(page.locator('[data-app-shell-workspace="ov"]'))
    .locator('[data-mobile-navigation="true"]')
    .locator('nav[aria-label="OV Mobile Navigation"]')
    .locator('a[href]');
  return {
    header,
    // A legitimate producer dialog can aria-hide its background. DOM markers
    // still prove painted chrome; CSS-hidden or detached navigation cannot.
    navigation: visible(desktop.or(mobile).or(operatorMobile)),
    greeting: visible(
      frame.locator('h2[data-testid="chat-empty-state-greeting-text"]')
    ),
  };
}

async function rejectDashboardError(page) {
  if (
    (await visible(page.locator('[data-testid="dashboard-error"]')).count()) > 0
  ) {
    throw new Error(
      'Captured app route rendered dashboard error UI instead of authenticated shell'
    );
  }
}

function isChatRoute(route) {
  return route === '/app/chat' || route.startsWith('/app/chat/');
}

/**
 * Streamed chrome paints before React owns it. Until then a client update, such
 * as the session response, can swap it back to the skeleton (JOV-18016).
 */
async function waitForHydratedNavigation(page, navigation) {
  const deadline = Date.now() + AUTHENTICATED_SHELL_WAIT_MS;
  while (
    !(await navigation.evaluateAll(links =>
      links.some(link =>
        Object.keys(link).some(key => key.startsWith('__reactProps$'))
      )
    ))
  ) {
    if (Date.now() >= deadline)
      throw new Error('Captured app shell navigation never hydrated');
    await page.waitForTimeout(HYDRATION_POLL_MS);
  }
}

/** Wait for loaded chrome, never the initial streaming skeleton. */
export async function waitForAuthenticatedShell(page, route) {
  if (!route.startsWith('/app/')) return;
  const shell = authenticatedShell(page, route);
  await visible(shell.header.or(page.getByTestId('dashboard-error')))
    .first()
    .waitFor({ state: 'visible', timeout: AUTHENTICATED_SHELL_WAIT_MS });
  await rejectDashboardError(page);
  await shell.navigation.first().waitFor({
    state: 'visible',
    timeout: AUTHENTICATED_SHELL_WAIT_MS,
  });
  await waitForHydratedNavigation(page, shell.navigation);
  if (isChatRoute(route)) {
    // JOV-7150: the loading greeting-region has no loaded h2 -text marker.
    await shell.greeting.first().waitFor({
      state: 'visible',
      timeout: NEW_CHAT_EMPTY_WAIT_MS,
    });
  }
}

/** The PR's changed files that this page was opened to show. */
function filesShownOn(route) {
  const record = join(
    process.env.PR_VISUAL_OUT ?? 'pr-visual-artifacts',
    'routing.json'
  );
  if (!existsSync(record)) return [];
  const { files } = JSON.parse(readFileSync(record, 'utf8'));
  return files.filter(file => routeChangedFiles([file]).routes.includes(route));
}

/** Recheck the same live chrome after the strict route-state producer. */
export async function assertAuthenticatedShell(page, route) {
  if (!route.startsWith('/app/')) return;
  await rejectDashboardError(page);
  const shell = authenticatedShell(page, route);
  if (isChatRoute(route)) {
    // Route refresh can briefly remount the loading region after initial
    // readiness. Wait for the loaded heading again before taking evidence.
    await shell.greeting
      .or(visible(page.getByTestId('dashboard-error')))
      .first()
      .waitFor({ state: 'visible', timeout: NEW_CHAT_EMPTY_WAIT_MS });
    await rejectDashboardError(page);
  }
  if ((await shell.navigation.count()) === 0) {
    throw new Error('Captured app route did not render authenticated shell');
  }
  if (
    (await visible(page.locator('[data-workspace-lock="true"]')).count()) > 0
  ) {
    const files = filesShownOn(route).join(', ') || 'the changed file';
    throw new Error(
      `The Ovie privacy lock covered the capture of ${route}, so the picture shows none of ${files}. Add a Storybook story for that component.`
    );
  }
}

import {
  hasHomeSurveyCaptureState,
  prepareHomeSurveyCapture,
} from './pr-visual-capture-home-survey.mjs';
import {
  FOUNDER_FUNNEL_CAPTURE_ROUTE,
  HOME_SURVEY_CAPTURE_ROUTE,
  LIBRARY_CATALOG_CAPTURE_ROUTE,
  METADATA_AGENT_CAPTURE_ROUTE,
  REFERRAL_LINK_CAPTURE_ROUTE,
  SETTINGS_CONNECTORS_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';
import { PRESENCE_CONNECTIONS_CAPTURE_ROUTE } from './pr-visual-presence-route.mjs';
import { LIBRARY_WORK_CAPTURE_ROUTE } from './pr-visual-work-capture.mjs';

const visible = locator => locator.filter({ visible: true }).first();
const LIBRARY_FIXTURE_TITLES = ['Take Me Over', 'Night Drive', 'Summer Lights'];
const LIBRARY_TRACK_TITLE = 'Take Me Over (Extended Mix)';
const LIBRARY_TRACK_MODES = ['table', 'stack'];
const LIBRARY_SHELL_RELEASE_TITLE = 'All This Noise EP';
// Columns with no production source (signed-in audit DE-04) must never return.
const DATALESS_LIBRARY_COLUMNS = /^(?:BPM|Key|Energy|Rating)$/;
const DEAD_END_COPY = /unavailable|not available|coming soon/i;

const FOUNDER_FUNNEL_DESCRIPTION =
  'Accounts created during the fixture window. Inspect underlying entities.';

/** Measure the actual funnel's loaded drill-down without requesting admin data. */
async function prepareFounderFunnelCapture(page, timeout) {
  const fixture = visible(page.getByTestId('founder-funnel-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  await fixture
    .getByRole('heading', { name: 'Customer Funnel', exact: true })
    .waitFor({ state: 'visible', timeout });
  const accounts = fixture
    .getByTestId('founder-funnel-stage-accounts_created')
    .and(fixture.getByRole('link', { name: /^Accounts created\b/ }));
  await accounts.getByText('42', { exact: true }).waitFor({
    state: 'visible',
    timeout,
  });
  const description = await accounts.evaluate(link => {
    const id = link.getAttribute('aria-describedby');
    return id ? link.ownerDocument.getElementById(id)?.textContent : null;
  });
  if (description !== FOUNDER_FUNNEL_DESCRIPTION)
    throw new Error('Founder Funnel drill-down has no fixture description');
  await fixture.scrollIntoViewIfNeeded();
  return {
    state: 'founder-funnel-loaded',
    description,
    presentationOnly: true,
  };
}

async function requireLibraryTrackViewport(page, fixture, timeout) {
  const documentOverflow = await page.evaluate(
    () =>
      Math.max(
        document.documentElement.scrollWidth,
        document.body.scrollWidth
      ) - document.documentElement.clientWidth
  );
  if (documentOverflow > 1)
    throw new Error('Library catalog overflowed the document viewport');
  const viewport = fixture.getByRole('region', {
    name: 'Release track table',
    exact: true,
  });
  await viewport.waitFor({ state: 'visible', timeout });
  const initial = await viewport.evaluate(element => ({
    left: element.scrollLeft,
    range: element.scrollWidth - element.clientWidth,
    overflow: getComputedStyle(element).overflowX,
  }));
  if (!['auto', 'scroll'].includes(initial.overflow))
    throw new Error(
      'Library track table is not a usable horizontal scroll region'
    );
  const focused = await page.evaluateHandle(() => document.activeElement);
  try {
    if (initial.range > 1) {
      await viewport.evaluate(element => {
        element.scrollLeft = 0;
      });
      // The real copy control is already in the native Tab order. Do not
      // invent a widget role or a separate focus stop for its scroll owner.
      const keyboardTarget = viewport.getByRole('button', {
        name: /^Copy Title:/,
      });
      await keyboardTarget.focus();
      await keyboardTarget.press('ArrowRight');
      try {
        await page.waitForFunction(
          () =>
            document.querySelector('[data-testid="catalog-track-viewport"]')
              ?.scrollLeft > 0,
          undefined,
          { timeout }
        );
      } catch (cause) {
        throw new Error('Library track table cannot scroll by keyboard', {
          cause,
        });
      }
      // Reach the native keyboard endpoint before testing the wheel independently.
      await keyboardTarget.press('ArrowLeft');
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="catalog-track-viewport"]')
            ?.scrollLeft === 0,
        undefined,
        { timeout }
      );
      await viewport.hover();
      await page.mouse.wheel(initial.range, 0);
      try {
        await page.waitForFunction(
          () => {
            const element = document.querySelector(
              '[data-testid="catalog-track-viewport"]'
            );
            return (
              element &&
              element.scrollWidth - element.clientWidth - element.scrollLeft <=
                1
            );
          },
          undefined,
          { timeout }
        );
      } catch (cause) {
        throw new Error('Library track table cannot reach its horizontal end', {
          cause,
        });
      }
    }
    const endCell = visible(
      viewport.getByText('USABC2600001', { exact: true })
    );
    await endCell.waitFor({ state: 'visible', timeout });
    const bounds = await endCell.evaluate(element => {
      const region = element.closest('[data-testid="catalog-track-viewport"]');
      if (!region) return null;
      const cell = element.getBoundingClientRect();
      const frame = region.getBoundingClientRect();
      return {
        left: cell.left,
        right: cell.right,
        width: cell.width,
        textFits: element.scrollWidth <= element.clientWidth + 1,
        start: frame.left + region.clientLeft,
        end: frame.left + region.clientLeft + region.clientWidth,
      };
    });
    if (
      !bounds ||
      bounds.width <= 0 ||
      !bounds.textFits ||
      bounds.left < bounds.start - 1 ||
      bounds.right > bounds.end + 1
    )
      throw new Error(
        `Library track table clipped its final metadata cell: ${JSON.stringify(bounds)}`
      );
  } finally {
    await viewport.evaluate((element, left) => {
      element.scrollTo({ left, behavior: 'instant' });
      const active = document.activeElement;
      if (active instanceof HTMLElement && element.contains(active))
        active.blur();
    }, initial.left);
    await focused.evaluate(element => {
      if (element instanceof HTMLElement)
        element.focus({ preventScroll: true });
    });
    await focused.dispose();
  }
  return { documentOverflow, horizontalEndReachable: true };
}

/** Actual catalog columns with explicit fixture rows; no request or write. */
async function prepareLibraryCatalog(page, timeout) {
  const fixture = visible(page.getByTestId('library-catalog-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  for (const title of LIBRARY_FIXTURE_TITLES)
    await visible(fixture.getByText(title, { exact: true })).waitFor({
      state: 'visible',
      timeout,
    });
  if (
    await fixture
      .getByRole('columnheader', { name: DATALESS_LIBRARY_COLUMNS })
      .count()
  )
    throw new Error('Library catalog offered a column with no data source');
  if (await fixture.getByText(DEAD_END_COPY).count())
    throw new Error('Library catalog rendered dead-end copy');
  const release = visible(fixture.getByTestId('catalog-shell-release'));
  await visible(
    release.getByRole('listitem', { name: LIBRARY_SHELL_RELEASE_TITLE })
  ).waitFor({ state: 'visible', timeout });
  for (const mode of LIBRARY_TRACK_MODES) {
    const track = visible(fixture.getByTestId(`catalog-track-${mode}`));
    await track.waitFor({ state: 'visible', timeout });
    await visible(
      track.getByText(LIBRARY_TRACK_TITLE, { exact: true })
    ).waitFor({
      state: 'visible',
      timeout,
    });
    await visible(track.getByText('3:34', { exact: true })).waitFor({
      state: 'visible',
      timeout,
    });
  }
  const tableViewport = await requireLibraryTrackViewport(
    page,
    fixture,
    timeout
  );
  return {
    state: 'library-catalog-row-states',
    rows: LIBRARY_FIXTURE_TITLES,
    trackTitle: LIBRARY_TRACK_TITLE,
    trackModes: LIBRARY_TRACK_MODES,
    shellReleaseTitle: LIBRARY_SHELL_RELEASE_TITLE,
    tableViewport,
    presentationOnly: true,
  };
}

const LIBRARY_WORK_TITLES = [
  ...LIBRARY_FIXTURE_TITLES,
  'Take Me Over Tee',
  'Night Drive (Official Video)',
];
const LIBRARY_WORK_SELECTED = 'Take Me Over';

/**
 * Actual Work page over fixture assets: toolbar, every row kind, then the
 * real inspector's Files tab for one release. Opening a row and a tab is
 * presentation only; with no profile the surface makes no request or write.
 */
async function prepareLibraryWork(page, timeout) {
  const fixture = visible(page.getByTestId('library-work-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  const surface = visible(fixture.getByTestId('library-surface'));
  await surface.waitFor({ state: 'visible', timeout });
  await visible(surface.getByTestId('library-stage-tabs')).waitFor({
    state: 'visible',
    timeout,
  });
  for (const title of LIBRARY_WORK_TITLES)
    await visible(surface.getByText(title, { exact: true })).waitFor({
      state: 'visible',
      timeout,
    });
  await visible(
    surface.getByText(LIBRARY_WORK_SELECTED, { exact: true })
  ).click({ timeout });
  // Desktop paints the inspector in the shell's rail slot; below lg the same
  // drawer is a full-screen sheet portaled to <body>, outside the fixture.
  const inspector = visible(page.getByTestId('library-asset-drawer'));
  await visible(
    inspector
      .getByTestId('library-asset-entity-header')
      .filter({ hasText: LIBRARY_WORK_SELECTED })
  ).waitFor({ state: 'visible', timeout });
  await visible(
    inspector.getByRole('tab', { name: 'Files', exact: true })
  ).click({ timeout });
  await visible(inspector.getByTestId('library-files-panel')).waitFor({
    state: 'visible',
    timeout,
  });
  if (
    (await fixture.getByText(DEAD_END_COPY).count()) ||
    (await inspector.getByText(DEAD_END_COPY).count())
  )
    throw new Error('Work page rendered dead-end copy');
  return {
    state: 'library-work-files-inspector',
    rows: LIBRARY_WORK_TITLES,
    selectedWork: LIBRARY_WORK_SELECTED,
    presentationOnly: true,
  };
}

/** Actual panel with a prepared package; initialData skips every request. */
async function prepareMetadataAgent(page, timeout) {
  const fixture = visible(page.getByTestId('metadata-agent-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  await fixture
    .getByRole('heading', { name: 'Xperi Submission Ops For Take Me Over' })
    .waitFor({ state: 'visible', timeout });
  await visible(fixture.getByText('Missing Fields', { exact: true })).waitFor({
    state: 'visible',
    timeout,
  });
  if (await fixture.getByText(DEAD_END_COPY).count())
    throw new Error('Metadata agent rendered dead-end copy');
  return {
    state: 'metadata-agent-prepared-package',
    releaseTitle: 'Take Me Over',
    presentationOnly: true,
  };
}

// The referral program records and pays nothing yet (signed-in audit TRU-02).
const PAYOUT_CLAIM = /earn|commission|payout|%/i;

/** Actual referral section, loaded and reserved; no code is created. */
async function prepareReferralLink(page, timeout) {
  const fixture = visible(page.getByTestId('referral-link-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  const loaded = visible(fixture.getByTestId('referral-link-loaded'));
  await visible(loaded.getByText('Referral link', { exact: true })).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(loaded.getByRole('button', { name: /^Copy\b/ })).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(fixture.getByTestId('referral-link-loading')).waitFor({
    state: 'visible',
    timeout,
  });
  if (await fixture.getByText(PAYOUT_CLAIM).count())
    throw new Error('Referral settings promised a payout');
  return {
    state: 'referral-link-loaded-and-reserved',
    presentationOnly: true,
  };
}

// The design partner's Presence rows (JOV-7140) must never show a quota as a
// status, a route word as a handle, or the generic link glyph.
const PRESENCE_FIXTURE_ROWS = 12;
const PRESENCE_REGRESSIONS = /Limit Reached|@artist/;
const GENERIC_LINK_GLYPH = 'M13.828 10.172';

/** Actual Presence workspace with the dogfood rows; no request or write. */
async function preparePresenceConnections(page, timeout) {
  const fixture = visible(
    page.getByTestId('presence-connections-render-fixture')
  );
  await fixture.waitFor({ state: 'visible', timeout });
  const titles = fixture.locator('div.truncate.text-sm', {
    hasText: 'Tim White',
  });
  await visible(titles).waitFor({ state: 'visible', timeout });
  if ((await titles.count()) !== PRESENCE_FIXTURE_ROWS)
    throw new Error('Presence did not title every dogfood row');
  if (await fixture.getByText(PRESENCE_REGRESSIONS).count())
    throw new Error('Presence rendered a quota status or route-word handle');
  if ((await fixture.innerHTML()).includes(GENERIC_LINK_GLYPH))
    throw new Error('Presence rendered the generic link glyph');
  return {
    state: 'presence-connections-dogfood-rows',
    rows: PRESENCE_FIXTURE_ROWS,
    presentationOnly: true,
  };
}

/**
 * Actual Integrations section: a usable YouTube Connect path plus a Spotify
 * deployment_setup row that must not offer Connect (JOV-7363).
 */
async function prepareSettingsConnectors(page, timeout) {
  const fixture = visible(
    page.getByTestId('settings-connectors-render-fixture')
  );
  await fixture.waitFor({ state: 'visible', timeout });
  await visible(
    fixture.getByText('Connected accounts', { exact: true })
  ).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(fixture.getByTestId('connector-setup-notice')).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(
    fixture.getByRole('button', { name: 'Connect YouTube', exact: true })
  ).waitFor({ state: 'visible', timeout });
  if (await fixture.getByRole('button', { name: 'Connect Spotify' }).count())
    throw new Error('Setup-unavailable Spotify still offered Connect');
  if (await fixture.getByText(/coming soon/i).count())
    throw new Error('Integrations rendered coming-soon dead-end copy');
  return {
    state: 'settings-connectors-setup-truth',
    presentationOnly: true,
  };
}

export async function prepareAppFixtureCapture(page, route, timeout = 30_000) {
  if (route === FOUNDER_FUNNEL_CAPTURE_ROUTE)
    return prepareFounderFunnelCapture(page, timeout);
  if (route === HOME_SURVEY_CAPTURE_ROUTE)
    return prepareHomeSurveyCapture(page, timeout);
  if (route === LIBRARY_CATALOG_CAPTURE_ROUTE)
    return prepareLibraryCatalog(page, timeout);
  if (route === LIBRARY_WORK_CAPTURE_ROUTE)
    return prepareLibraryWork(page, timeout);
  if (route === METADATA_AGENT_CAPTURE_ROUTE)
    return prepareMetadataAgent(page, timeout);
  if (route === REFERRAL_LINK_CAPTURE_ROUTE)
    return prepareReferralLink(page, timeout);
  if (route === PRESENCE_CONNECTIONS_CAPTURE_ROUTE)
    return preparePresenceConnections(page, timeout);
  if (route === SETTINGS_CONNECTORS_CAPTURE_ROUTE)
    return prepareSettingsConnectors(page, timeout);
  return null;
}

export function hasAppFixtureCaptureState(route, observed) {
  if (route === FOUNDER_FUNNEL_CAPTURE_ROUTE)
    return (
      observed?.state === 'founder-funnel-loaded' &&
      observed.description === FOUNDER_FUNNEL_DESCRIPTION &&
      observed.presentationOnly === true
    );
  if (route === HOME_SURVEY_CAPTURE_ROUTE)
    return hasHomeSurveyCaptureState(observed);
  if (route === LIBRARY_CATALOG_CAPTURE_ROUTE)
    return (
      observed?.state === 'library-catalog-row-states' &&
      LIBRARY_FIXTURE_TITLES.every(title => observed.rows?.includes(title)) &&
      observed.trackTitle === LIBRARY_TRACK_TITLE &&
      LIBRARY_TRACK_MODES.every(mode => observed.trackModes?.includes(mode)) &&
      observed.shellReleaseTitle === LIBRARY_SHELL_RELEASE_TITLE &&
      Number.isFinite(observed.tableViewport?.documentOverflow) &&
      observed.tableViewport.documentOverflow >= 0 &&
      observed.tableViewport.documentOverflow <= 1 &&
      observed.tableViewport.horizontalEndReachable === true &&
      observed.presentationOnly === true
    );
  if (route === LIBRARY_WORK_CAPTURE_ROUTE)
    return (
      observed?.state === 'library-work-files-inspector' &&
      LIBRARY_WORK_TITLES.every(title => observed.rows?.includes(title)) &&
      observed.selectedWork === LIBRARY_WORK_SELECTED &&
      observed.presentationOnly === true
    );
  if (route === METADATA_AGENT_CAPTURE_ROUTE)
    return (
      observed?.state === 'metadata-agent-prepared-package' &&
      observed.releaseTitle === 'Take Me Over' &&
      observed.presentationOnly === true
    );
  if (route === REFERRAL_LINK_CAPTURE_ROUTE)
    return (
      observed?.state === 'referral-link-loaded-and-reserved' &&
      observed.presentationOnly === true
    );
  if (route === PRESENCE_CONNECTIONS_CAPTURE_ROUTE)
    return (
      observed?.state === 'presence-connections-dogfood-rows' &&
      observed.rows === PRESENCE_FIXTURE_ROWS &&
      observed.presentationOnly === true
    );
  if (route === SETTINGS_CONNECTORS_CAPTURE_ROUTE)
    return (
      observed?.state === 'settings-connectors-setup-truth' &&
      observed.presentationOnly === true
    );
  return true;
}

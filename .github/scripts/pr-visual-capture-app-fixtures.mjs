import {
  CONNECTORS_CAPTURE_ROUTE,
  LIBRARY_CATALOG_CAPTURE_ROUTE,
  METADATA_AGENT_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';
import { PRESENCE_CONNECTIONS_CAPTURE_ROUTE } from './pr-visual-presence-route.mjs';

const visible = locator => locator.filter({ visible: true }).first();
const LIBRARY_FIXTURE_TITLES = ['Take Me Over', 'Night Drive', 'Summer Lights'];
// Columns with no production source (signed-in audit DE-04) must never return.
const DATALESS_LIBRARY_COLUMNS = /^(?:BPM|Key|Energy|Rating)$/;
const DEAD_END_COPY = /unavailable|not available|coming soon/i;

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
  return {
    state: 'library-catalog-row-states',
    rows: LIBRARY_FIXTURE_TITLES,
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

/** Actual Connections client over explicit state; no OAuth request runs. */
async function prepareConnectors(page, timeout) {
  const fixture = visible(page.getByTestId('connectors-render-fixture'));
  await fixture.waitFor({ state: 'visible', timeout });
  await fixture
    .getByRole('heading', { name: 'Connections', exact: true })
    .waitFor({ state: 'visible', timeout });
  await fixture
    .getByRole('status', { name: 'Spotify status: Not Offered', exact: true })
    .waitFor({ state: 'visible', timeout });
  await visible(
    fixture.getByRole('button', { name: 'Connect YouTube', exact: true })
  ).waitFor({ state: 'visible', timeout });
  if (await fixture.getByRole('button', { name: /Connect Spotify/ }).count())
    throw new Error('Connections offered a connector Jovie cannot start');
  if (await fixture.getByText(DEAD_END_COPY).count())
    throw new Error('Connections rendered dead-end copy');
  return {
    state: 'connectors-offered-and-not-offered',
    notOffered: ['Spotify'],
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

export async function prepareAppFixtureCapture(page, route, timeout = 30_000) {
  if (route === LIBRARY_CATALOG_CAPTURE_ROUTE)
    return prepareLibraryCatalog(page, timeout);
  if (route === METADATA_AGENT_CAPTURE_ROUTE)
    return prepareMetadataAgent(page, timeout);
  if (route === CONNECTORS_CAPTURE_ROUTE)
    return prepareConnectors(page, timeout);
  if (route === PRESENCE_CONNECTIONS_CAPTURE_ROUTE)
    return preparePresenceConnections(page, timeout);
  return null;
}

export function hasAppFixtureCaptureState(route, observed) {
  if (route === LIBRARY_CATALOG_CAPTURE_ROUTE)
    return (
      observed?.state === 'library-catalog-row-states' &&
      LIBRARY_FIXTURE_TITLES.every(title => observed.rows?.includes(title)) &&
      observed.presentationOnly === true
    );
  if (route === METADATA_AGENT_CAPTURE_ROUTE)
    return (
      observed?.state === 'metadata-agent-prepared-package' &&
      observed.releaseTitle === 'Take Me Over' &&
      observed.presentationOnly === true
    );
  if (route === CONNECTORS_CAPTURE_ROUTE)
    return (
      observed?.state === 'connectors-offered-and-not-offered' &&
      observed.notOffered?.includes('Spotify') === true &&
      observed.presentationOnly === true
    );
  if (route === PRESENCE_CONNECTIONS_CAPTURE_ROUTE)
    return (
      observed?.state === 'presence-connections-dogfood-rows' &&
      observed.rows === PRESENCE_FIXTURE_ROWS &&
      observed.presentationOnly === true
    );
  return true;
}

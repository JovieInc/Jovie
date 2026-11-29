import {
  LIBRARY_CATALOG_CAPTURE_ROUTE,
  METADATA_AGENT_CAPTURE_ROUTE,
  REFERRAL_LINK_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';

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

export async function prepareAppFixtureCapture(page, route, timeout = 30_000) {
  if (route === LIBRARY_CATALOG_CAPTURE_ROUTE)
    return prepareLibraryCatalog(page, timeout);
  if (route === METADATA_AGENT_CAPTURE_ROUTE)
    return prepareMetadataAgent(page, timeout);
  if (route === REFERRAL_LINK_CAPTURE_ROUTE)
    return prepareReferralLink(page, timeout);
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
  if (route === REFERRAL_LINK_CAPTURE_ROUTE)
    return (
      observed?.state === 'referral-link-loaded-and-reserved' &&
      observed.presentationOnly === true
    );
  return true;
}

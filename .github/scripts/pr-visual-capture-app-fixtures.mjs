import { fileURLToPath } from 'node:url';
import {
  hasHomeSurveyCaptureState,
  prepareHomeSurveyCapture,
} from './pr-visual-capture-home-survey.mjs';
import {
  CHAT_TOOL_RESULT_CAPTURE_ROUTE,
  FOUNDER_FUNNEL_CAPTURE_ROUTE,
  HOME_SURVEY_CAPTURE_ROUTE,
  LIBRARY_CATALOG_CAPTURE_ROUTE,
  METADATA_AGENT_CAPTURE_ROUTE,
  REFERRAL_LINK_CAPTURE_ROUTE,
  RELEASE_FACE_APPROVALS_CAPTURE_ROUTE,
  SETTINGS_CONNECTORS_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';
import { PRESENCE_CONNECTIONS_CAPTURE_ROUTE } from './pr-visual-presence-route.mjs';
import {
  APPROVED_PHOTOS_CAPTURE_ROUTE,
  LIBRARY_DOCUMENTS_CAPTURE_ROUTE,
  LIBRARY_WORK_AUDIO_CAPTURE_ROUTE,
  LIBRARY_WORK_CAPTURE_ROUTE,
  RELEASE_AUDIO_CAPTURE_ROUTE,
} from './pr-visual-work-capture.mjs';

const visible = locator => locator.filter({ visible: true }).first();
const LIBRARY_FIXTURE_TITLES = ['Take Me Over', 'Night Drive', 'Summer Lights'];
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
  const admin = fixture.getByTestId('admin-conversion-funnel');
  await admin
    .getByRole('heading', { name: 'User conversion funnel' })
    .waitFor({ state: 'visible', timeout });
  await admin
    .getByText('Onboarding complete', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await admin
    .getByText('17', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await fixture.scrollIntoViewIfNeeded();
  return {
    state: 'founder-funnel-loaded',
    adminActivation: 17,
    description,
    presentationOnly: true,
  };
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
  return {
    state: 'library-catalog-row-states',
    rows: LIBRARY_FIXTURE_TITLES,
    presentationOnly: true,
  };
}

const LIBRARY_WORK_TITLES = [
  ...LIBRARY_FIXTURE_TITLES,
  'Take Me Over Tee',
  'Night Drive (Official Video)',
];
const LIBRARY_WORK_SELECTED = 'Take Me Over';
const LIBRARY_WORK_AUDIO_DRAFT = 'Night Drive';
const LIBRARY_WORK_PREVIEW = 'https://cdn.invalid/preview.mp3';
const LIBRARY_WORK_AUDIO_BYTES = fileURLToPath(
  new URL(
    '../../apps/web/public/test-fixtures/e2e-track-silence.wav',
    import.meta.url
  )
);

async function prepareLibraryWorkAudio(page, inspector, timeout) {
  // Use the real panel and local audio bytes. The capture has no database or
  // Blob credentials, so its snippet read is served as fixture data.
  await page.route(LIBRARY_WORK_PREVIEW, request =>
    request.fulfill({
      path: LIBRARY_WORK_AUDIO_BYTES,
      contentType: 'audio/wav',
      headers: { 'access-control-allow-origin': '*' },
    })
  );
  await page.route('**/api/library/audio/snippet?*', request =>
    request.fulfill({ json: { snippet: null } })
  );
  await Promise.all([
    page.waitForResponse(
      response => {
        const url = new URL(response.url());
        return (
          url.pathname === '/api/library/audio/snippet' &&
          url.searchParams.get('previewUrl') === LIBRARY_WORK_PREVIEW &&
          response.ok()
        );
      },
      { timeout }
    ),
    visible(inspector.getByTestId(/^library-file-audio:/)).click({ timeout }),
  ]);
  await visible(inspector.getByTestId('library-audio-ready')).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(
    inspector.getByTestId('audio-waveform-surface').locator('svg')
  ).waitFor({ state: 'visible', timeout });
}

/**
 * Actual Work page over fixture assets: toolbar, every row kind, then the
 * real inspector's Files tab for one release. Opening a row and a tab is
 * presentation only; with no profile the surface makes no request or write.
 */
async function prepareLibraryWork(page, timeout, route) {
  const audioDetail = route === LIBRARY_WORK_AUDIO_CAPTURE_ROUTE;
  const captureAudioUpload = route === RELEASE_AUDIO_CAPTURE_ROUTE;
  const selectedWork = captureAudioUpload
    ? LIBRARY_WORK_AUDIO_DRAFT
    : LIBRARY_WORK_SELECTED;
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
  await visible(surface.getByText(selectedWork, { exact: true })).click({
    timeout,
  });
  // Desktop paints the inspector in the shell's rail slot; below lg the same
  // drawer is a full-screen sheet portaled to <body>, outside the fixture.
  const inspector = visible(page.getByTestId('library-asset-drawer'));
  await visible(
    inspector
      .getByTestId('library-asset-entity-header')
      .filter({ hasText: selectedWork })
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
  if (captureAudioUpload) {
    // Hold the token request in the browser so no upload leaves the fixture.
    const tokenUrl = '**/api/library/audio/upload-token';
    await page.route(tokenUrl, () => {});
    const tokenRequest = page.waitForRequest(tokenUrl, { timeout });
    await Promise.all([
      tokenRequest,
      inspector.getByTestId('library-attach-file-input').setInputFiles(
        {
          name: 'capture.mp3',
          mimeType: 'audio/mpeg',
          buffer: Buffer.from('fixture audio'),
        },
        { timeout }
      ),
    ]);
    const progress = visible(
      inspector.getByRole('progressbar', { name: 'Uploading Audio' })
    );
    await progress.waitFor({ state: 'visible', timeout });
    await progress.scrollIntoViewIfNeeded({ timeout });
    const percent = await progress.getAttribute('aria-valuenow');
    if (percent !== '0') throw new Error('Expected a pending audio transfer');
    return {
      state: 'library-work-audio-upload',
      selectedWork,
      progressPercent: 0,
      presentationOnly: true,
    };
  }

  if (audioDetail) await prepareLibraryWorkAudio(page, inspector, timeout);
  return {
    state: audioDetail
      ? 'library-work-audio-detail'
      : 'library-work-files-inspector',
    rows: LIBRARY_WORK_TITLES,
    selectedWork,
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

async function prepareLibraryDocumentsCapture(page, timeout) {
  const fixture = page.getByTestId('library-documents-render-fixture');
  const pinned = fixture.getByRole('button', {
    name: 'Voice and brand, pinned',
  });
  const draft = fixture.getByRole('button', { name: /Release notes/ });
  await pinned.waitFor({ state: 'visible', timeout });
  await draft.waitFor({ state: 'visible', timeout });
  const [pinnedBounds, draftBounds] = await Promise.all([
    pinned.boundingBox(),
    draft.boundingBox(),
  ]);
  if (!pinnedBounds || !draftBounds || pinnedBounds.y >= draftBounds.y)
    throw new Error('Voice and brand must precede ordinary documents');
  return { state: 'library-voice-and-brand-pinned', presentationOnly: true };
}

async function prepareChatToolResultCapture(page, timeout) {
  const thread = page.getByTestId('chat-tool-result-render-fixture');
  await thread
    .getByText('Show me the revenue trend.', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await thread
    .getByTestId('entity-mention-span')
    .getByText('Northstar Records', { exact: true })
    .waitFor({ state: 'visible', timeout });
  const card = thread.getByTestId('chat-ops-data-card');
  await card.waitFor({ state: 'visible', timeout });
  if ((await card.getAttribute('data-card-kind')) !== 'revenue')
    throw new Error('Expected a revenue tool card in the fixture conversation');
  for (const section of ['hero-delta', 'facts', 'chart']) {
    await card.getByTestId(`chat-ops-data-card-${section}`).waitFor({
      state: 'visible',
      timeout,
    });
  }
  await card.scrollIntoViewIfNeeded({ timeout });
  return { state: 'chat-tool-result', presentationOnly: true };
}

async function prepareReleaseFaceApprovals(page, timeout) {
  const fixture = visible(
    page.getByTestId('release-face-approvals-render-fixture')
  );
  await fixture
    .getByRole('heading', { name: 'Face Approvals' })
    .waitFor({ timeout });
  await fixture.locator('[data-artwork-state="image"]').waitFor({ timeout });
  for (const [number, status] of Object.entries({
    1: 'Approved',
    2: 'Unapproved',
  })) {
    const row = fixture.getByRole('listitem').filter({
      has: page.getByText(`Face ${number}`, { exact: true }),
    });
    await row.getByText(status, { exact: true }).waitFor({ timeout });
  }
  await fixture
    .getByRole('button', { name: 'Save face status' })
    .waitFor({ timeout });
  return { state: 'release-face-approvals-recorded', presentationOnly: true };
}

export async function prepareAppFixtureCapture(page, route, timeout = 30_000) {
  if (route === CHAT_TOOL_RESULT_CAPTURE_ROUTE)
    return prepareChatToolResultCapture(page, timeout);
  if (route === LIBRARY_DOCUMENTS_CAPTURE_ROUTE)
    return prepareLibraryDocumentsCapture(page, timeout);
  if (route === FOUNDER_FUNNEL_CAPTURE_ROUTE)
    return prepareFounderFunnelCapture(page, timeout);
  if (route === HOME_SURVEY_CAPTURE_ROUTE)
    return prepareHomeSurveyCapture(page, timeout);
  if (route === LIBRARY_CATALOG_CAPTURE_ROUTE)
    return prepareLibraryCatalog(page, timeout);
  if (
    route === LIBRARY_WORK_CAPTURE_ROUTE ||
    route === LIBRARY_WORK_AUDIO_CAPTURE_ROUTE ||
    route === RELEASE_AUDIO_CAPTURE_ROUTE
  )
    return prepareLibraryWork(page, timeout, route);
  if (route === APPROVED_PHOTOS_CAPTURE_ROUTE) {
    await page
      .getByRole('heading', { name: 'Approved Photos' })
      .waitFor({ timeout });
    const photos = page.getByRole('img', { name: /Edited photo from/ });
    await photos.last().waitFor({ timeout });
    if ((await photos.count()) !== 4)
      throw new Error('Expected four approved photos');
    await photos.evaluateAll(images =>
      Promise.all(images.map(image => image.decode()))
    );
    return { state: 'library-approved-photos', presentationOnly: true };
  }
  if (route === METADATA_AGENT_CAPTURE_ROUTE)
    return prepareMetadataAgent(page, timeout);
  if (route === RELEASE_FACE_APPROVALS_CAPTURE_ROUTE)
    return prepareReleaseFaceApprovals(page, timeout);
  if (route === REFERRAL_LINK_CAPTURE_ROUTE)
    return prepareReferralLink(page, timeout);
  if (route === PRESENCE_CONNECTIONS_CAPTURE_ROUTE)
    return preparePresenceConnections(page, timeout);
  if (route === SETTINGS_CONNECTORS_CAPTURE_ROUTE)
    return prepareSettingsConnectors(page, timeout);
  return null;
}

export function hasAppFixtureCaptureState(route, observed) {
  if (route === CHAT_TOOL_RESULT_CAPTURE_ROUTE)
    return (
      observed?.state === 'chat-tool-result' &&
      observed.presentationOnly === true
    );
  if (route === LIBRARY_DOCUMENTS_CAPTURE_ROUTE)
    return (
      observed?.state === 'library-voice-and-brand-pinned' &&
      observed.presentationOnly === true
    );
  if (route === APPROVED_PHOTOS_CAPTURE_ROUTE)
    return (
      observed?.state === 'library-approved-photos' &&
      observed.presentationOnly === true
    );
  if (route === FOUNDER_FUNNEL_CAPTURE_ROUTE)
    return (
      observed?.state === 'founder-funnel-loaded' &&
      observed.adminActivation === 17 &&
      observed.description === FOUNDER_FUNNEL_DESCRIPTION &&
      observed.presentationOnly === true
    );
  if (route === HOME_SURVEY_CAPTURE_ROUTE)
    return hasHomeSurveyCaptureState(observed);
  if (route === LIBRARY_CATALOG_CAPTURE_ROUTE)
    return (
      observed?.state === 'library-catalog-row-states' &&
      LIBRARY_FIXTURE_TITLES.every(title => observed.rows?.includes(title)) &&
      observed.presentationOnly === true
    );
  if (route === RELEASE_AUDIO_CAPTURE_ROUTE)
    return (
      observed?.state === 'library-work-audio-upload' &&
      observed.selectedWork === LIBRARY_WORK_AUDIO_DRAFT &&
      observed.progressPercent === 0 &&
      observed.presentationOnly === true
    );
  if (
    route === LIBRARY_WORK_CAPTURE_ROUTE ||
    route === LIBRARY_WORK_AUDIO_CAPTURE_ROUTE
  )
    return (
      observed?.state ===
        (route === LIBRARY_WORK_AUDIO_CAPTURE_ROUTE
          ? 'library-work-audio-detail'
          : 'library-work-files-inspector') &&
      LIBRARY_WORK_TITLES.every(title => observed.rows?.includes(title)) &&
      observed.selectedWork === LIBRARY_WORK_SELECTED &&
      observed.presentationOnly === true
    );
  if (route === RELEASE_FACE_APPROVALS_CAPTURE_ROUTE)
    return (
      observed?.state === 'release-face-approvals-recorded' &&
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

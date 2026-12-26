import {
  RECORDING_HOST_CAPTURE_ROUTE,
  TASKS_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';

const visible = locator => locator.filter({ visible: true }).first();
// Existing reserved Tasks fixture; no recording or external-agent row is needed.
export const TASKS_CAPTURE_FIXTURE_TITLE =
  "Approve single artwork for 'Neon Skyline'";
const STUDIO_TITLE = 'Task recording preview';
// TeleprompterStudioHost.test.tsx sends this exact detail to the real Host, so a
// value the Host rejects fails there before it times out a capture.
export const RECORDING_HOST_CAPTURE_CONTEXT = {
  profileId: '00000000-0000-4000-8000-000000000102',
  kind: 'promo',
  title: STUDIO_TITLE,
  script: 'A display-only script preview.',
  showcaseVariant: 'direct',
  source: 'chat_proposal',
};

async function preparePopulatedTasks(page, timeout) {
  const workspace = visible(
    page.locator(
      '#main-content [data-testid="tasks-workspace"][data-interactive-ready="true"]'
    )
  );
  await workspace.waitFor({ state: 'visible', timeout });
  const has = page.getByText(TASKS_CAPTURE_FIXTURE_TITLE, { exact: true });
  const rowSelector = '[data-testid^="task-line-row-"]';
  // On desktop the list lives in the shell sidebar beside the icons (JOV-17988).
  const rows = workspace
    .locator(rowSelector)
    .or(page.getByTestId('tasks-contextual-index').locator(rowSelector));
  const row = visible(rows.filter({ has }));
  await row.waitFor({ state: 'visible', timeout });
  await row.getByText(TASKS_CAPTURE_FIXTURE_TITLE, { exact: true }).click({
    timeout,
  });
  const title = visible(workspace.getByLabel(/^Task title$/i));
  await title.waitFor({ state: 'visible', timeout });
  if ((await title.textContent()) !== TASKS_CAPTURE_FIXTURE_TITLE)
    throw new Error('Selected task detail did not match its populated row');
  await title.scrollIntoViewIfNeeded();
  return {
    state: 'tasks-populated-detail',
    selectedTask: TASKS_CAPTURE_FIXTURE_TITLE,
    presentationOnly: true,
  };
}

export function isInside(inner, outer) {
  const slack = 1;
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.width <= outer.x + outer.width + slack &&
    inner.y + inner.height <= outer.y + outer.height + slack
  );
}

async function requireOnScreen(page, area, name) {
  const viewport = { x: 0, y: 0, ...page.viewportSize() };
  const controls = await area.locator('button:visible').all();
  if (controls.length === 0) throw new Error(`${name} has no controls`);
  for (const control of controls)
    if (!isInside(await control.boundingBox(), viewport))
      throw new Error(
        `${name} control is off screen: ${await control.innerText()}`
      );
}

/** Every control stays reachable in both light modes, the wider one included. */
async function requireReachableControls(page, studio, timeout) {
  const dock = studio.getByRole('region', {
    name: 'Studio Controls',
    exact: true,
  });
  await requireOnScreen(page, dock, 'Studio dock');
  const light = dock.getByRole('button', { name: 'Light', exact: true });
  await light.click({ timeout });
  const panel = studio.getByTestId('teleprompter-studio-light');
  for (const mode of ['Full White', 'Edges']) {
    await panel.getByRole('radio', { name: mode, exact: true }).click({
      timeout,
    });
    await requireOnScreen(page, dock, `Studio dock in ${mode}`);
    await requireOnScreen(page, panel, `Light panel in ${mode}`);
  }
  await light.click({ timeout });
  await panel.waitFor({ state: 'hidden', timeout });
}

/** Real mounted Host and Studio; denied media is a presentation input only. */
async function prepareRecordingHost(page, timeout) {
  // Exercise a real client selection before dispatching the mounted Host event.
  // The existing fixture detail is read-only and needs no recording binding.
  await preparePopulatedTasks(page, timeout);
  // The shell reports its one load time in a POST as soon as it settles. Sent
  // later, the guard below would blame the Host for it.
  await page.waitForFunction(
    () => globalThis.__jovieFirstDashboardReady !== undefined,
    undefined,
    { timeout }
  );
  const blockedMutations = [];
  // Remains installed until this isolated capture context closes. Late writes
  // also invalidate the observed receipt, instead of escaping after assertions.
  await page.route('**/*', async route => {
    const request = route.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method()))
      return route.continue();
    blockedMutations.push({
      method: request.method(),
      path: new URL(request.url()).pathname,
    });
    return route.abort();
  });
  await page.evaluate(detail => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          throw new DOMException(
            'Display fixture denies media',
            'NotAllowedError'
          );
        },
        enumerateDevices: async () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    globalThis.dispatchEvent(
      new CustomEvent('jovie:teleprompter-start', { detail })
    );
  }, RECORDING_HOST_CAPTURE_CONTEXT);
  const studio = visible(
    page.getByRole('dialog', { name: `Record ${STUDIO_TITLE}`, exact: true })
  );
  await studio.waitFor({ state: 'visible', timeout });
  await studio.getByTestId('teleprompter-studio-camera-blocked').waitFor({
    state: 'visible',
    timeout,
  });
  await studio
    .getByRole('heading', {
      name: 'Jovie needs your camera and mic',
      exact: true,
    })
    .waitFor({ state: 'visible', timeout });
  const record = studio.getByTestId('teleprompter-studio-record');
  await record.waitFor({ state: 'visible', timeout });
  if (
    (await record.isEnabled()) ||
    (await studio.getAttribute('data-phase')) !== 'ready'
  )
    throw new Error('Camera-denied Studio was shown as able to record');
  await requireReachableControls(page, studio, timeout);
  if (blockedMutations.length > 0)
    throw new Error('Host presentation attempted a mutating request');
  return {
    state: 'recording-host-camera-denied',
    title: STUDIO_TITLE,
    source: RECORDING_HOST_CAPTURE_CONTEXT.source,
    camera: 'denied',
    recordingEnabled: false,
    blockedMutations,
    presentationOnly: true,
  };
}

export async function prepareTaskStateCapture(page, route, timeout = 30_000) {
  if (route === TASKS_CAPTURE_ROUTE)
    return preparePopulatedTasks(page, timeout);
  if (route === RECORDING_HOST_CAPTURE_ROUTE)
    return prepareRecordingHost(page, timeout);
  return null;
}

export function hasTaskStateCapture(route, observed) {
  if (route === TASKS_CAPTURE_ROUTE)
    return (
      observed?.state === 'tasks-populated-detail' &&
      observed.selectedTask === TASKS_CAPTURE_FIXTURE_TITLE &&
      observed.presentationOnly === true
    );
  if (route === RECORDING_HOST_CAPTURE_ROUTE)
    return (
      observed?.state === 'recording-host-camera-denied' &&
      observed.title === STUDIO_TITLE &&
      observed.source === RECORDING_HOST_CAPTURE_CONTEXT.source &&
      observed.camera === 'denied' &&
      observed.recordingEnabled === false &&
      Array.isArray(observed.blockedMutations) &&
      observed.blockedMutations.length === 0 &&
      observed.presentationOnly === true
    );
  return true;
}

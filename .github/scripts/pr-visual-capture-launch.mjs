import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from './pr-visual-capture-app-fixtures.mjs';
import {
  hasExternalCaptureState,
  prepareExternalCapture,
} from './pr-visual-capture-external.mjs';
import {
  hasOnboardingCaptureState,
  prepareOnboardingCapture,
} from './pr-visual-capture-onboarding.mjs';
import {
  ACCOUNT_CAPTURE_ROUTE,
  DEMO_RELEASES_CAPTURE_ROUTE,
  RECORDING_HOST_CAPTURE_ROUTE,
  RECORDING_TAKES_CAPTURE_ROUTE,
  RECORDING_TASK_CAPTURE_ROUTE,
  TASKS_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';
import {
  hasTaskStateCapture,
  prepareTaskStateCapture,
} from './pr-visual-capture-task-states.mjs';

const visible = locator => locator.filter({ visible: true }).first();
const DEMO_RELEASE_TITLE = "I'm Not Alone Remixes";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function prepareAccount(page, timeout) {
  const account = visible(page.getByTestId('account-settings-section'));
  const identity = visible(account.getByTestId('account-identity-summary'));
  await identity.waitFor({ state: 'visible', timeout });
  await identity
    .getByTestId('account-identity-email')
    .filter({ hasText: /^[^\s@]+@[^\s@]+$/ })
    .waitFor({ state: 'visible', timeout });
  await account
    .getByTestId('session-row')
    .first()
    .waitFor({ state: 'visible', timeout });
  return { state: 'account-signed-in', presentationOnly: true };
}

/** Select the real task row and require the prepared action in its editor. */
async function prepareRecordingTask(page, timeout) {
  const workspace = visible(page.getByTestId('tasks-workspace'));
  await workspace.waitFor({ state: 'visible', timeout });
  const title = 'Record my release announcement';
  await workspace.getByText(title, { exact: true }).click({ timeout });
  const pane = visible(page.getByTestId('task-document-pane'));
  await pane.waitFor({ state: 'visible', timeout });
  const action = pane.getByRole('region', {
    name: 'Recording Action',
    exact: true,
  });
  await action.waitFor({ state: 'visible', timeout });
  const link = action.getByRole('link', { name: 'Review Script', exact: true });
  await link.waitFor({ state: 'visible', timeout });
  const href = await link.getAttribute('href');
  const document = new URL(href ?? '', 'http://capture.invalid');
  const documentId = document.searchParams.get('document');
  if (
    document.origin !== 'http://capture.invalid' ||
    document.pathname !== '/app/library' ||
    !UUID.test(documentId ?? '')
  )
    throw new Error('Prepared task has no revision-bound document link');
  const record = action.getByRole('button', { name: 'Record', exact: true });
  await record.waitFor({ state: 'visible', timeout });
  if (!(await record.isEnabled()))
    throw new Error('Prepared recording action is unavailable');
  await action.scrollIntoViewIfNeeded();
  return {
    state: 'task-recording-prepared',
    selectedTask: title,
    documentId,
    presentationOnly: true,
  };
}

// One take in each state StudioTakesSheet can show, in fixture order.
const TAKE_STATES = [
  {
    take: 'Take 1',
    detail: 'Script',
    name: 'Keeper',
    enabled: true,
    pressed: 'true',
  },
  {
    take: 'Take 2',
    detail: 'Answer · What were you feeling the night you wrote it?',
    name: 'Mark Keeper',
    enabled: true,
    pressed: 'false',
  },
  {
    take: 'Take 3',
    detail: 'Saving…',
    name: 'Mark Keeper',
    enabled: false,
    pressed: 'false',
  },
  {
    take: 'Take 4',
    detail: "Didn't save",
    name: 'Retry',
    enabled: true,
    pressed: null,
  },
];

function isInside(inner, outer) {
  const slack = 1;
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.width <= outer.x + outer.width + slack &&
    inner.y + inner.height <= outer.y + outer.height + slack
  );
}

/** Actual source component with explicit state inputs; never a media receipt. */
async function prepareTakes(page, timeout) {
  await page
    .getByTestId('recording-takes-render-fixture')
    .waitFor({ state: 'visible', timeout });
  const sheet = page.getByTestId('teleprompter-studio-takes');
  await sheet.waitFor({ state: 'visible', timeout });
  if (
    !isInside(await sheet.boundingBox(), { x: 0, y: 0, ...page.viewportSize() })
  )
    throw new Error('Takes sheet is cut off by the screen edge');
  const list = await sheet.getByRole('list').boundingBox();
  for (const { take, detail, name, enabled, pressed } of TAKE_STATES) {
    const row = sheet.getByRole('listitem').filter({ hasText: take });
    await row
      .getByText(detail, { exact: true })
      .waitFor({ state: 'visible', timeout });
    const control = row.getByRole('button', { name, exact: true });
    await control.waitFor({ state: 'visible', timeout });
    if (
      (await control.isEnabled()) !== enabled ||
      (await control.getAttribute('aria-pressed')) !== pressed
    )
      throw new Error(`Incorrect take decision control state: ${take}`);
    if (!isInside(await control.boundingBox(), list))
      throw new Error(`${take} pushes ${name} out of view`);
  }
  const unsaved = sheet.getByRole('listitem').filter({ hasText: 'Take 4' });
  if (await unsaved.getByRole('button', { name: /Keeper/ }).count())
    throw new Error('Unsaved take was shown as a settled choice');
  return {
    state: 'recording-takes-decision-states',
    decisionStates: ['kept', 'saved', 'saving', 'failed'],
    presentationOnly: true,
  };
}

export async function prepareLaunchCapture(
  page,
  route,
  { timeout = 30_000 } = {}
) {
  if (route === DEMO_RELEASES_CAPTURE_ROUTE) {
    const rowTitle = page
      .getByTestId('shell-releases-view')
      .locator('[data-shell-release-row]')
      .getByText(DEMO_RELEASE_TITLE, { exact: true });
    await visible(rowTitle).waitFor({ state: 'visible', timeout });
    return {
      state: 'releases-populated',
      releaseTitle: DEMO_RELEASE_TITLE,
      presentationOnly: true,
    };
  }
  if (route === ACCOUNT_CAPTURE_ROUTE) return prepareAccount(page, timeout);
  if (route === TASKS_CAPTURE_ROUTE || route === RECORDING_HOST_CAPTURE_ROUTE)
    return prepareTaskStateCapture(page, route, timeout);
  if (route === RECORDING_TASK_CAPTURE_ROUTE)
    return prepareRecordingTask(page, timeout);
  if (route === RECORDING_TAKES_CAPTURE_ROUTE)
    return prepareTakes(page, timeout);
  return (
    (await prepareOnboardingCapture(page, route, timeout)) ??
    (await prepareAppFixtureCapture(page, route, timeout)) ??
    prepareExternalCapture(page, route, timeout)
  );
}

export function hasLaunchCaptureState(route, observed) {
  if (route === DEMO_RELEASES_CAPTURE_ROUTE)
    return (
      observed?.state === 'releases-populated' &&
      observed.releaseTitle === DEMO_RELEASE_TITLE &&
      observed.presentationOnly === true
    );
  if (route === ACCOUNT_CAPTURE_ROUTE)
    return (
      observed?.state === 'account-signed-in' &&
      observed.presentationOnly === true
    );
  if (route === RECORDING_TASK_CAPTURE_ROUTE)
    return (
      observed?.state === 'task-recording-prepared' &&
      observed.selectedTask === 'Record my release announcement' &&
      UUID.test(observed.documentId ?? '') &&
      observed.presentationOnly === true
    );
  if (route === RECORDING_TAKES_CAPTURE_ROUTE)
    return (
      observed?.state === 'recording-takes-decision-states' &&
      Array.isArray(observed.decisionStates) &&
      ['kept', 'saved', 'saving', 'failed'].every(state =>
        observed.decisionStates.includes(state)
      ) &&
      observed.presentationOnly === true
    );
  return (
    hasOnboardingCaptureState(route, observed) &&
    hasTaskStateCapture(route, observed) &&
    hasExternalCaptureState(route, observed) &&
    hasAppFixtureCaptureState(route, observed)
  );
}

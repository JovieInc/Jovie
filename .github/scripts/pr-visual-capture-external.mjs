import {
  EXTERNAL_TASK_CAPTURE_ROUTE,
  RELEASE_ASSIGNEE_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';

const visible = locator => locator.filter({ visible: true }).first();

/** Real task consumers, with only a reserved assignment presentation input. */
export async function prepareExternalCapture(page, route, timeout = 30_000) {
  if (route === RELEASE_ASSIGNEE_CAPTURE_ROUTE) {
    const fixture = page.getByTestId('external-assignee-render-fixture');
    await fixture.waitFor({ state: 'visible', timeout });
    await fixture
      .getByText('Agent', { exact: true })
      .waitFor({ state: 'visible', timeout });
    return {
      state: 'release-external-assignee',
      assignee: 'Agent',
      presentationOnly: true,
    };
  }
  if (route !== EXTERNAL_TASK_CAPTURE_ROUTE) return null;
  const workspace = visible(page.getByTestId('tasks-workspace'));
  await workspace.waitFor({ state: 'visible', timeout });
  const selectedTask = 'Prepare the release script';
  const has = page.getByText(selectedTask, { exact: true });
  const rowSelector = '[data-testid^="task-line-row-"]';
  // On desktop the list lives in the shell sidebar beside the icons (JOV-17988).
  const row = visible(
    workspace
      .locator(rowSelector)
      .or(page.getByTestId('tasks-contextual-index').locator(rowSelector))
      .filter({ has })
  );
  await row.waitFor({ state: 'visible', timeout });
  if (await row.getByText(/working/i).count())
    throw new Error('Assignment alone was shown as agent execution');
  await row.getByText(selectedTask, { exact: true }).click({ timeout });
  const panel = visible(workspace.getByTestId('task-document-pane'));
  await panel.waitFor({ state: 'visible', timeout });
  await panel
    .getByText('Agent', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await panel
    .getByText('Not Started', { exact: true })
    .waitFor({ state: 'visible', timeout });
  if (await panel.getByText(/working on it/i).count())
    throw new Error('Assignment alone was shown as agent execution');
  await panel.scrollIntoViewIfNeeded();
  return {
    state: 'task-external-assignee',
    selectedTask,
    assignee: 'Agent',
    execution: 'not-started',
    presentationOnly: true,
  };
}

export function hasExternalCaptureState(route, observed) {
  if (
    route !== EXTERNAL_TASK_CAPTURE_ROUTE &&
    route !== RELEASE_ASSIGNEE_CAPTURE_ROUTE
  )
    return true;
  if (observed?.assignee !== 'Agent' || observed.presentationOnly !== true)
    return false;
  return route === RELEASE_ASSIGNEE_CAPTURE_ROUTE
    ? observed.state === 'release-external-assignee'
    : observed.state === 'task-external-assignee' &&
        observed.selectedTask === 'Prepare the release script' &&
        observed.execution === 'not-started';
}

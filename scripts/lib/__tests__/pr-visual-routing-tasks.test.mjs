import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareExternalCapture } from '../../../.github/scripts/pr-visual-capture-external.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';

// Split from pr-visual-routing-boundaries.test.mjs to stay under the size-500 guard.

function externalPage({
  missingAgent = false,
  working = false,
  overflow = false,
} = {}) {
  const actions = [];
  const locator = path => ({
    filter: () => locator(path),
    first: () => locator(path),
    or: () => locator(path),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, options) =>
      locator(`${path}/${role}:${String(options?.name ?? '')}`),
    getByText: text => locator(`${path}/${String(text)}`),
    waitFor: async () => {
      if (missingAgent && path.endsWith('/Jovie'))
        throw new Error('Jovie assignee label missing');
    },
    isVisible: async () => !overflow,
    click: async () => actions.push(path),
    scrollIntoViewIfNeeded: async () => {},
    count: async () => (working ? 1 : 0),
  });
  return { page: locator('page'), actions };
}

const externalRoute = '/app/tasks?capture=external-agent';
const releaseAssigneeRoute = '/renders/surfaces/external-task-assignee';

test('external-assignee routing keeps the task and release renderers distinct', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/tasks/task-presentation.ts',
      'apps/web/components/features/dashboard/release-tasks/ReleaseTaskAssigneeBadge.tsx',
    ]).routes,
    ['/app/tasks', externalRoute, releaseAssigneeRoute]
  );
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts',
    ]).routes,
    ['/app/tasks', externalRoute]
  );
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts',
      'apps/web/components/features/dashboard/tasks/TaskRecordingAction.tsx',
    ]).routes,
    ['/app/tasks', externalRoute, '/app/tasks?capture=recording-prepared']
  );
  assert.equal(
    routeChangedFiles([
      'apps/web/lib/tasks/agent-execution.server.ts',
      'apps/web/lib/actions/task-agents/http.ts',
    ]).shouldReview,
    false
  );
  assert.equal(
    routeChangedFiles(['apps/web/lib/tasks/agent-execution-presentation.ts'])
      .review_status,
    'unavailable'
  );
});

test('actual All task consumers must show Jovie and Not Started without a working claim', async () => {
  const fixture = externalPage();
  const observed = await prepareExternalCapture(fixture.page, externalRoute);
  assert.equal(observed.state, 'task-external-assignee');
  assert.equal(observed.assignee, 'Jovie');
  assert.equal(observed.execution, 'not-started');
  assert.equal(fixture.actions.length, 1);
  assert.match(fixture.actions[0], /tab:/);
  await assert.rejects(
    prepareExternalCapture(
      externalPage({ missingAgent: true }).page,
      externalRoute
    ),
    /Jovie assignee label missing/
  );
  await assert.rejects(
    prepareExternalCapture(externalPage({ working: true }).page, externalRoute),
    /Assignment alone/
  );
});

test('narrow task headers select All through the existing overflow menu', async () => {
  const fixture = externalPage({ overflow: true });
  await prepareExternalCapture(fixture.page, externalRoute);
  assert.equal(fixture.actions.length, 2);
  assert.match(fixture.actions[0], /More tabs/);
  assert.match(fixture.actions[1], /menuitemradio:/);
});

test('release badge presentation is read-only and does not imply task execution', async () => {
  const fixture = externalPage();
  const observed = await prepareExternalCapture(
    fixture.page,
    releaseAssigneeRoute
  );
  assert.deepEqual(observed, {
    state: 'release-external-assignee',
    assignee: 'Agent',
    presentationOnly: true,
  });
  assert.deepEqual(fixture.actions, []);
  assert.equal(await prepareExternalCapture(fixture.page, '/app/chat'), null);
});

test('external captures cannot be certified by empty-shell PNGs or a wrong assignee', async () => {
  for (const route of [externalRoute, releaseAssigneeRoute]) {
    const manifest = {
      routes: [route],
      viewports: { desktop: {} },
      captures: [
        { route, viewport: 'desktop', status: 'captured', path: 'actual.png' },
      ],
    };
    assert.equal(validateCaptureManifest(manifest).ok, false);
    manifest.captures[0].observed = await prepareExternalCapture(
      externalPage().page,
      route
    );
    assert.equal(validateCaptureManifest(manifest).ok, true);
    manifest.captures[0].observed.assignee = 'Me';
    assert.equal(validateCaptureManifest(manifest).ok, false);
  }
});

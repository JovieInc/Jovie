import assert from 'node:assert/strict';
import test from 'node:test';
import {
  routeChangedFiles,
  TASKS_CAPTURE_ROUTE,
} from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('task section grouping and its fixtures capture the Tasks route', () => {
  for (const file of [
    'apps/web/lib/tasks/task-sections.ts',
    'apps/web/lib/tasks/fixtures/task-sections.ts',
  ]) {
    const result = routeChangedFiles([file]);
    assert.deepEqual(result.routes, [TASKS_CAPTURE_ROUTE]);
    assert.equal(result.missingCoverage, undefined);
  }
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('Workspace selection capture', () => {
  for (const file of [
    'apps/web/components/features/dashboard/dashboard-nav/navigation-state.ts',
    'packages/ui/atoms/segment-control.tsx',
    'packages/ui/atoms/segment-control.stories.tsx',
  ]) {
    it(`captures the populated Contacts workspace for ${file}`, () => {
      assert.deepEqual(routeChangedFiles([file]), {
        shouldReview: true,
        routes: ['/app/contacts'],
        reason: 'ui-change',
        review_status: 'advisory',
      });
    });
  }
});

// ci-lane: script-contract-node group=pr-visual-capture-workspace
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

  // JOV-16085: Links inspector / workspace changes must capture /app/links,
  // never fail closed as unsupported-surface.
  for (const file of [
    'apps/web/app/app/(shell)/links/LinksPageClient.tsx',
    'apps/web/app/app/(shell)/links/page.tsx',
    'apps/web/app/app/(shell)/links/links-data.ts',
    'apps/web/app/app/(shell)/links/_lib/screen-cert-fixture.ts',
  ]) {
    it(`captures the Links workspace for ${file}`, () => {
      assert.deepEqual(routeChangedFiles([file]), {
        shouldReview: true,
        routes: ['/app/links'],
        reason: 'ui-change',
        review_status: 'advisory',
      });
    });
  }
});

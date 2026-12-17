import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { hasAppFixtureCaptureState } from '../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { captureStoryId } from '../../../.github/scripts/pr-visual-story-capture.mjs';
import { LIBRARY_DOCUMENTS_CAPTURE_ROUTE } from '../../../.github/scripts/pr-visual-work-capture.mjs';

it('routes the Tour Date sidebar source and story to the same populated fixture', () => {
  const component =
    'apps/web/components/features/dashboard/organisms/tour-dates/TourDateSidebar';
  const story = `${component}.stories.tsx`;
  const routed = routeChangedFiles([`${component}.tsx`, story]);
  assert.equal(routed.shouldReview, true);
  assert.equal(routed.missingCoverage, undefined);
  const storySource = readFileSync(story, 'utf8');
  const title = storySource.match(/const meta = \{\s*title: '([^']+)'/)?.[1];
  assert.ok(title);
  assert.deepEqual(routed.routes.map(captureStoryId), [
    `${title.toLowerCase().replaceAll('/', '-')}--selected`,
  ]);
  assert.match(storySource, /export const Selected: Story/);
});

it('documents desktop rail placement without the superseded 1280px threshold', () => {
  const guide = readFileSync(
    '.claude/skills/design-system/guides/components.md',
    'utf8'
  );
  assert.match(guide, /Open or pinned rails push at desktop \(lg and up\)/);
  assert.match(guide, /only transient previews overlay/);
  assert.match(guide, /Below lg, the drawer uses a sheet/);
  assert.doesNotMatch(guide, /pushed at >= 1280/);
});

it('routes the Ovie certification and admin adapter to their own populated stories', () => {
  const admin = 'apps/web/components/features/admin';
  const captures = routeChangedFiles([
    `${admin}/certifications/CertificationDetailRail.tsx`,
    `${admin}/certifications/CertificationDetailRail.stories.tsx`,
    `${admin}/layout/AdminDetailRail.tsx`,
  ]);
  assert.equal(captures.missingCoverage, undefined);
  assert.deepEqual(captures.routes.map(captureStoryId), [
    'features-admin-certifications-certificationdetailrail--review-ready',
    'features-admin-layout-admindetailrail--open',
  ]);
});

it('routes the shared property row to its empty-value policy story', () => {
  const component = 'apps/web/components/molecules/drawer/DrawerPropertyRow';
  const captures = routeChangedFiles([
    `${component}.tsx`,
    `${component}.stories.tsx`,
  ]);
  assert.equal(captures.missingCoverage, undefined);
  assert.deepEqual(captures.routes.map(captureStoryId), [
    'molecules-drawer-drawerpropertyrow--empty-value',
  ]);
});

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

it('requires the pinned Library documents capture for the document workspace and its loaders', () => {
  const routed = routeChangedFiles([
    'apps/web/app/app/(shell)/library/CreatorDocumentList.tsx',
    'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.stories.tsx',
    'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
    'apps/web/app/app/(shell)/library/page.tsx',
    'apps/web/app/api/library/documents/route.ts',
    'apps/web/lib/creator-documents/types.ts',
    'apps/web/lib/db/creator-documents/document-cursor.ts',
    'apps/web/lib/db/creator-documents/library-page.ts',
    'apps/web/lib/db/creator-documents/store.ts',
    'apps/web/lib/screen-cert/LibraryDocumentsRenderFixture.tsx',
  ]);
  assert.deepEqual(routed.routes, [LIBRARY_DOCUMENTS_CAPTURE_ROUTE]);
  assert.equal(routed.missingCoverage, undefined);
  assert.equal(
    hasAppFixtureCaptureState(LIBRARY_DOCUMENTS_CAPTURE_ROUTE, null),
    false
  );
  assert.equal(
    hasAppFixtureCaptureState(LIBRARY_DOCUMENTS_CAPTURE_ROUTE, {
      state: 'library-voice-and-brand-pinned',
      presentationOnly: true,
    }),
    true
  );
});

it('routes shared entity tab changes to the four-tab Links story', () => {
  const directory = 'apps/web/components/molecules/drawer';
  const captures = routeChangedFiles(
    ['EntityRail.tsx', 'EntityRail.stories.tsx', 'entityRailConfig.ts'].map(
      file => `${directory}/${file}`
    )
  );
  assert.deepEqual(captures.routes.map(captureStoryId), [
    'molecules-drawer-entityrail--link',
  ]);
});

it('routes shared drawer action changes to the optical alignment story', () => {
  const component = 'apps/web/components/molecules/drawer/DrawerActionRow';
  const captures = routeChangedFiles([
    `${component}.tsx`,
    `${component}.stories.tsx`,
  ]);
  assert.deepEqual(captures.routes.map(captureStoryId), [
    'molecules-drawer-draweractionrow--inline-link',
  ]);
});

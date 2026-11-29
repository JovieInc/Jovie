import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { loadSurfaceRegistry } from '../../../.github/scripts/pr-visual-surface-registry.mjs';

// Changed files that map to a rendered page the capture can open: global
// styles, the signed-in shell chrome and signed-in workspace pages. Unsupported
// and non-rendering inputs stay in pr-visual-routing-boundaries.test.mjs.

test('global style sources capture the public home and the loaded app shell', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/globals.css',
      'apps/web/lib/brand/tokens.ts',
    ]),
    {
      shouldReview: true,
      routes: ['/', '/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('DashboardNav chrome uses the existing authenticated loaded shell producer', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx',
      'apps/web/app/api/chat/confirm-edit/route.ts',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('dashboard nav rows use the authenticated loaded shell producer', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/dashboard-nav/InboxAttentionLink.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('the dashboards list captures its own signed-in page', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/dashboards/page.tsx',
      'apps/web/components/features/views/DashboardsTable.tsx',
      'apps/web/components/features/views/DashboardsTable.stories.tsx',
      'apps/web/components/features/views/DashboardsTable.test.tsx',
    ]),
    {
      shouldReview: true,
      routes: ['/app/dashboards'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
  const neighbor = 'apps/web/components/features/views/ViewRenderer.tsx';
  assert.deepEqual(routeChangedFiles([neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

// Every surface file is its own proof: each listed path captures exactly the
// routes it names, and each reviewed server-only path needs no screenshot.
test('each surface file captures exactly the routes it names', () => {
  const { exactRoutes, nonRendering } = loadSurfaceRegistry();
  assert.ok(exactRoutes.size > 0);
  for (const [file, routes] of exactRoutes) {
    assert.deepEqual(
      routeChangedFiles([file]),
      {
        shouldReview: true,
        routes: [...routes].sort((a, b) => a.localeCompare(b)),
        reason: 'ui-change',
        review_status: 'advisory',
      },
      file
    );
  }
  for (const file of nonRendering) {
    assert.equal(routeChangedFiles([file]).shouldReview, false, file);
  }
});

test('the surface registry rejects overlapping or malformed entries', t => {
  const scripts = new URL('../../../.github/scripts/', import.meta.url);
  const withEntry = (dir, name, entry) => {
    const root = mkdtempSync(join(tmpdir(), 'pr-visual-registry-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const copy of ['pr-visual-surfaces', 'pr-visual-non-rendering'])
      cpSync(new URL(copy, scripts), join(root, copy), { recursive: true });
    writeFileSync(join(root, dir, name), JSON.stringify(entry));
    return () => loadSurfaceRegistry(pathToFileURL(`${root}/`));
  };
  const tasksFile = 'apps/web/lib/queries/useTasksQuery.ts';
  const serverFile = 'apps/web/lib/tasks/types.ts';
  assert.throws(
    withEntry('pr-visual-surfaces', 'zz-dup.json', {
      why: 'Duplicate owner.',
      routes: ['/app/chat'],
      files: [tasksFile],
    }),
    /already in pr-visual-surfaces\/tasks\.json/
  );
  assert.throws(
    withEntry('pr-visual-surfaces', 'zz-server.json', {
      why: 'Claims a server-only path.',
      routes: ['/app/chat'],
      files: [serverFile],
    }),
    /also non-rendering/
  );
  assert.throws(
    withEntry('pr-visual-surfaces', 'zz-route.json', {
      why: 'Route without a slash.',
      routes: ['app/chat'],
      files: ['apps/web/components/Unlisted.tsx'],
    }),
    /"routes" must list capture routes/
  );
  assert.throws(
    withEntry('pr-visual-non-rendering', 'zz-key.json', {
      why: 'Unknown key.',
      files: ['apps/web/lib/unlisted.ts'],
      route: '/',
    }),
    /unknown key "route"/
  );
  assert.throws(
    withEntry('pr-visual-non-rendering', 'zz-why.json', {
      files: ['apps/web/lib/unlisted.ts'],
    }),
    /"why" must say/
  );
});

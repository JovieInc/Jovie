import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';
import {
  COMPONENT_CHECKER_CAPTURE_ROUTE,
  captureFixturePersona,
} from '../../../.github/scripts/pr-visual-auth-capture.mjs';
import {
  assertCaptureResponse,
  assertCaptureSurface,
  hiddenRegisteredDoorRoutes,
  isExpectedNotFoundConsoleError,
  isNotFoundCaptureRoute,
  NOT_FOUND_CAPTURE_ROUTE,
  PROFILE_NOT_FOUND_CAPTURE_ROUTE,
  RETIRED_EDITOR_CAPTURE_ROUTE,
} from '../../../.github/scripts/pr-visual-capture-not-found.mjs';
import * as surfaces from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

const { routeChangedFiles } = surfaces;
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const readSource = path => readFileSync(resolve(repoRoot, path), 'utf8');
const BASE_URL = 'http://127.0.0.1:3100';
const response = status => ({
  ok: () => status >= 200 && status < 300,
  status: () => status,
});
const BOTH = [NOT_FOUND_CAPTURE_ROUTE, PROFILE_NOT_FOUND_CAPTURE_ROUTE].sort(
  (a, b) => a.localeCompare(b)
);

test('PR #27148 files route to the rendered 404 page, not missing coverage', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/not-found.tsx',
      'apps/web/lib/seo/not-found-metadata.ts',
    ]),
    {
      shouldReview: true,
      routes: BOTH,
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

for (const [file, routes] of [
  ['apps/web/app/not-found.tsx', [NOT_FOUND_CAPTURE_ROUTE]],
  ['apps/web/app/[username]/[slug]/not-found.tsx', [NOT_FOUND_CAPTURE_ROUTE]],
  ['apps/web/app/[username]/not-found.tsx', [PROFILE_NOT_FOUND_CAPTURE_ROUTE]],
  ['apps/web/lib/seo/not-found-metadata.ts', BOTH],
  ['apps/web/lib/routing/not-found-copy.ts', BOTH],
  ['apps/web/components/site/NotFoundPageContent.tsx', BOTH],
]) {
  test(`routes ${file} to its not-found boundary`, () => {
    const result = routeChangedFiles([file]);
    assert.deepEqual(result.routes, routes);
    assert.equal(result.missingCoverage, undefined);
    assert.equal(result.review_status, 'advisory');
  });
}

test('the root route cannot collide with a showcase surface', () => {
  const [, prefix, surface] =
    /^(\/demo\/showcase\/)([^/]+)$/.exec(NOT_FOUND_CAPTURE_ROUTE) ?? [];
  assert.equal(prefix, '/demo/showcase/');
  const ids = readSource(
    'apps/web/components/features/demo/showcase-surfaces.ts'
  );
  assert.ok(ids.includes('export const DEMO_SHOWCASE_SURFACE_IDS = ['));
  assert.ok(!ids.includes(`'${surface}'`), `${surface} is a showcase surface`);
  // Every other capture route is a real page; none may be the 404 path.
  for (const [name, value] of Object.entries(surfaces))
    if (name.endsWith('_CAPTURE_ROUTE') && typeof value === 'string')
      assert.notEqual(value.split('?')[0], NOT_FOUND_CAPTURE_ROUTE, name);
});

test('the smart-link boundary is the root 404 the root capture renders', () => {
  assert.match(
    readSource('apps/web/app/[username]/[slug]/not-found.tsx'),
    /^export \{ default \} from '\.\.\/\.\.\/not-found';$/m
  );
});

test('the profile route is a handle no account can own', () => {
  const handle = PROFILE_NOT_FOUND_CAPTURE_ROUTE.slice(1);
  assert.doesNotMatch(handle, /\//);
  const core = readSource('apps/web/lib/validation/username-core.ts');
  const max = Number(/USERNAME_MAX_LENGTH = (\d+);/.exec(core)?.[1]);
  assert.ok(max > 0, 'USERNAME_MAX_LENGTH not found');
  assert.ok(handle.length > max, `${handle} fits a ${max}-character handle`);
  // The page rejects the handle before any profile lookup.
  const page = readSource('apps/web/app/[username]/page.tsx');
  assert.match(page, /username\.length > USERNAME_MAX_LENGTH \|\|/);
  assert.match(
    page,
    /export default async function ArtistPage[^]*?assertValidProfileUsername\(username\);[^]*?getProfileAndLinks/
  );
});

test('a not-found route accepts exactly HTTP 404', () => {
  for (const route of BOTH) {
    assert.doesNotThrow(() => assertCaptureResponse(route, response(404)));
    for (const status of [200, 301, 403, 410, 500])
      assert.throws(
        () => assertCaptureResponse(route, response(status)),
        new RegExp(`^Error: HTTP ${status}; expected HTTP 404$`)
      );
    assert.throws(() => assertCaptureResponse(route, null), /HTTP unknown/);
  }
});

test('a checkout without availability data registers no hidden door', () => {
  const empty = mkdtempSync(join(tmpdir(), 'jovie-hidden-door-'));
  assert.equal(hiddenRegisteredDoorRoutes(empty).size, 0);
});

test('a registered door still hidden by the ledger expects the not-found boundary', () => {
  const hidden = hiddenRegisteredDoorRoutes(repoRoot);
  assert.ok(hidden.has('/you'));
  assert.ok(hidden.has('/u'));
  assert.equal(hidden.has('/claim'), false);
  for (const route of ['/you', '/u']) {
    assert.equal(isNotFoundCaptureRoute(route), true);
    assert.doesNotThrow(() => assertCaptureResponse(route, response(404)));
    assert.throws(
      () => assertCaptureResponse(route, response(200)),
      /^Error: HTTP 200; expected HTTP 404$/
    );
  }
});

test('deliberate red: a normal route that returns 404 still fails', () => {
  for (const route of [
    '/',
    '/signin',
    '/developers',
    '/demo/showcase/public-profile',
  ]) {
    assert.doesNotThrow(() => assertCaptureResponse(route, response(200)));
    assert.throws(
      () => assertCaptureResponse(route, response(404)),
      /^Error: HTTP 404$/
    );
  }
  // A look-alike of the 404 route is still a normal route.
  assert.throws(
    () => assertCaptureResponse(`${NOT_FOUND_CAPTURE_ROUTE}/x`, response(404)),
    /^Error: HTTP 404$/
  );
});

function developerGuideFixture({ visible = [], notFound = false } = {}) {
  return {
    locator: selector => ({
      waitFor: async () => {
        assert.ok(visible.includes(selector), `Missing surface: ${selector}`);
      },
    }),
    getByTestId: id => ({
      filter: () => ({
        first: () => ({
          isVisible: async () => id === 'not-found' && notFound,
        }),
      }),
    }),
  };
}

test('developer capture proves the guide rendered even when it documents HTTP 404', async () => {
  const visible = ['#developers-hero-heading', '#quickstart-heading'];
  const guide = 'Unknown or non-public profiles return a JSON 404 response.';
  await assert.doesNotReject(
    assertCaptureSurface(
      developerGuideFixture({ visible }),
      '/developers',
      guide
    )
  );
  await assert.rejects(
    assertCaptureSurface(
      developerGuideFixture({ visible: visible.slice(0, 1) }),
      '/developers',
      guide
    ),
    /Missing surface: #quickstart-heading/
  );
  await assert.rejects(
    assertCaptureSurface(
      developerGuideFixture({ visible, notFound: true }),
      '/developers',
      guide
    ),
    /did not render a meaningful surface/
  );
});

test('empty and soft-404 responses still fail normal capture', async () => {
  const page = developerGuideFixture();
  await assert.rejects(
    assertCaptureSurface(page, '/developers', ''),
    /did not render/
  );
  await assert.rejects(
    assertCaptureSurface(page, '/pricing', '404'),
    /did not render/
  );
  await assert.rejects(
    assertCaptureSurface(page, '/pricing', 'Content not found'),
    /did not render/
  );
});

test('only the 404 route ignores its own document 404 console error', () => {
  const message =
    'Failed to load resource: the server responded with a status of 404 (Not Found)';
  const own = new URL(NOT_FOUND_CAPTURE_ROUTE, BASE_URL).toString();
  const check = (route, text, url) =>
    isExpectedNotFoundConsoleError(route, text, url, BASE_URL);
  assert.equal(check(NOT_FOUND_CAPTURE_ROUTE, message, own), true);
  assert.equal(check('/', message, new URL('/', BASE_URL).toString()), false);
  assert.equal(
    check(NOT_FOUND_CAPTURE_ROUTE, message, `${BASE_URL}/x.js`),
    false
  );
  assert.equal(check(NOT_FOUND_CAPTURE_ROUTE, message, ''), false);
  assert.equal(
    check(NOT_FOUND_CAPTURE_ROUTE, message.replace('404', '500'), own),
    false
  );
});

test('the capture script uses the shared status rule', () => {
  const capture = readSource('.github/scripts/pr-visual-review-capture.mjs');
  for (const call of [
    'assertCaptureResponse(route, response);',
    'await assertCaptureSurface(page, route, pageText);',
    'isNotFoundCaptureRoute(route)',
    'isExpectedNotFoundConsoleError(',
  ])
    assert.ok(capture.includes(call), `capture script lacks ${call}`);
  assert.ok(!capture.includes('response.ok()'), 'capture checks ok() inline');
});

test('routes retired editor files and live registry consumers to rendered proof', () => {
  const plan = routeChangedFiles([
    'apps/web/app/exp/README.md',
    'apps/web/app/exp/page-builder/PageBuilderClient.tsx',
    'apps/web/app/exp/page-builder/page-builder.css',
    'apps/web/app/exp/page-builder/page.tsx',
    'apps/web/lib/design-studio/registry.tsx',
    'apps/web/lib/sections/registry.ts',
  ]);
  assert.deepEqual(plan.routes, [
    '/demo/showcase/music-ai-command',
    COMPONENT_CHECKER_CAPTURE_ROUTE,
    RETIRED_EDITOR_CAPTURE_ROUTE,
  ]);
  assert.equal(plan.missingCoverage, undefined);
  assert.equal(captureFixturePersona(COMPONENT_CHECKER_CAPTURE_ROUTE), 'admin');
  assert.equal(captureFixturePersona(RETIRED_EDITOR_CAPTURE_ROUTE), null);
});

test('the retired editor accepts a streamed miss but still requires a visible boundary', async () => {
  assert.doesNotThrow(() =>
    assertCaptureResponse(RETIRED_EDITOR_CAPTURE_ROUTE, response(200))
  );
  assert.doesNotThrow(() =>
    assertCaptureResponse(RETIRED_EDITOR_CAPTURE_ROUTE, response(404))
  );
  assert.throws(
    () => assertCaptureResponse(RETIRED_EDITOR_CAPTURE_ROUTE, response(500)),
    /HTTP 500/
  );
  await assert.rejects(
    assertCaptureSurface(
      { url: () => BASE_URL + '/signin' },
      RETIRED_EDITOR_CAPTURE_ROUTE,
      ''
    ),
    /redirected/
  );
  await assert.rejects(
    assertCaptureSurface(
      {
        url: () => BASE_URL + RETIRED_EDITOR_CAPTURE_ROUTE,
        getByTestId(id) {
          assert.equal(id, 'not-found');
          throw new Error('boundary missing');
        },
      },
      RETIRED_EDITOR_CAPTURE_ROUTE,
      ''
    ),
    /boundary missing/
  );
});

test('admin pages are captured as an admin at the address that serves them', () => {
  assert.deepEqual(
    surfaces.routeChangedFiles(['apps/web/lib/screenshots/types.ts']).routes,
    ['/app/ov/screenshots']
  );
  assert.equal(captureFixturePersona('/app/ov/screenshots'), 'admin');
  assert.equal(captureFixturePersona('/app/overview'), 'creator-ready');
});

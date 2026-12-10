import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildAppRouteIndex,
  describeDeadInternalRoute,
  firstPartyDeadRouteFailure,
  watchDeadInternalRoutes,
} from '../../../.github/scripts/pr-visual-capture-first-party-status.mjs';
import { isBlockingCaptureRuntimeFailure } from '../../../.github/scripts/pr-visual-review.mjs';

const BASE_URL = 'http://127.0.0.1:3100';

/** A miniature app tree with the shapes that decide the matcher. */
const FIXTURE = {
  'apps/web/app/page.tsx': '',
  'apps/web/app/(shell)/layout.tsx': '',
  'apps/web/app/(shell)/app/links/page.tsx': '',
  'apps/web/app/(shell)/app/releases/page.tsx': '',
  'apps/web/app/(shell)/app/releases/[releaseId]/tasks/page.tsx': '',
  'apps/web/app/(shell)/app/@modal/page.tsx': '',
  'apps/web/app/[username]/page.tsx': '',
  'apps/web/app/[username]/[slug]/page.tsx': '',
  'apps/web/app/[username]/[...slug]/page.tsx': '',
  'apps/web/app/api/health/route.ts': '',
  'apps/web/app/exp/page-builder/not-found-fixture.tsx': '',
};

let repoRoot;

beforeAll(() => {
  repoRoot = mkdtempSync(join(tmpdir(), 'first-party-status-'));
  for (const [file, body] of Object.entries(FIXTURE)) {
    const target = join(repoRoot, file);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, body);
  }
});

afterAll(() => {
  if (repoRoot) rmSync(repoRoot, { recursive: true, force: true });
});

const url = pathname => `${BASE_URL}${pathname}`;

describe('app route index', () => {
  it('serves the routes the tree actually answers', () => {
    const serves = buildAppRouteIndex(repoRoot);
    for (const pathname of [
      '/',
      '/app/links',
      '/app/releases',
      '/app/releases/rel_1/tasks',
      '/api/health',
      '/timwhite',
      '/timwhite/seaside-heights',
    ])
      expect(serves(pathname), pathname).toBe(true);
  });

  it('reports a path no endpoint answers as dead', () => {
    const serves = buildAppRouteIndex(repoRoot);
    for (const pathname of [
      '/app/releases/rel_1',
      '/app/releases/rel_1/downloads',
      '/app/unknown/branch',
    ])
      expect(serves(pathname), pathname).toBe(false);
  });

  it('prefers a literal segment over a dynamic sibling', () => {
    // `[username]/[...slug]` would match, but a literal `app/` branch wins, so
    // the unreachable release path cannot hide behind the public catch-all.
    const serves = buildAppRouteIndex(repoRoot);
    expect(serves('/app/releases/rel_1')).toBe(false);
    expect(serves('/timwhite/deep/unlisted/path')).toBe(true);
  });

  it('keeps route groups and parallel slots out of the URL', () => {
    const serves = buildAppRouteIndex(repoRoot);
    // `(shell)` wraps the tree rather than naming a segment, so `/app/links`
    // reaches it and the group name is never part of a served path.
    expect(serves('/app/links')).toBe(true);
    // The `@modal` slot adds no segment: its page answers `/app`, not `/app/@modal`.
    expect(serves('/app/@modal')).toBe(false);
  });
});

describe('first-party dead-route detection', () => {
  const context = extra => ({
    baseUrl: BASE_URL,
    route: '/app/links',
    servesRoute: buildAppRouteIndex(repoRoot),
    ...extra,
  });

  it('fails a first-party 404 on a path no route serves', () => {
    const failure = firstPartyDeadRouteFailure(
      { status: 404, url: url('/app/releases/screen-cert-release-1') },
      context()
    );
    expect(failure).toEqual({
      type: 'dead-internal-route',
      status: 404,
      url: url('/app/releases/screen-cert-release-1'),
      page: '/app/links',
    });
  });

  it('fails the prefetch form too, which is how the dead link was found', () => {
    const failure = firstPartyDeadRouteFailure(
      {
        status: 404,
        url: `${url('/app/releases/screen-cert-release-1')}?_rsc=1abc`,
      },
      context()
    );
    expect(failure).not.toBeNull();
    expect(failure.page).toBe('/app/links');
  });

  it('leaves a served path alone even when it answers 4xx for this persona', () => {
    expect(
      firstPartyDeadRouteFailure(
        { status: 403, url: url('/app/links') },
        context()
      )
    ).toBeNull();
  });

  it('ignores third-party origins and non-http schemes', () => {
    for (const bad of [
      'https://cdn.example.com/app/releases/rel_1',
      'data:text/plain,dead',
      'blob:http://127.0.0.1:3100/uuid',
    ])
      expect(
        firstPartyDeadRouteFailure({ status: 404, url: bad }, context())
      ).toBeNull();
  });

  it('ignores 5xx, which the existing http-5xx path owns', () => {
    expect(
      firstPartyDeadRouteFailure(
        { status: 503, url: url('/app/releases/rel_1') },
        context()
      )
    ).toBeNull();
  });

  it('ignores API paths, which may be legitimately absent', () => {
    expect(
      firstPartyDeadRouteFailure(
        { status: 404, url: url('/api/analytics/navigation') },
        context()
      )
    ).toBeNull();
  });

  it('does not fail a not-found fixture that misses on purpose', () => {
    const failure = firstPartyDeadRouteFailure(
      { status: 404, url: url('/exp/page-builder') },
      context({ expectsMiss: pathname => pathname === '/exp/page-builder' })
    );
    expect(failure).toBeNull();
  });

  it('stays silent when the checkout has no app tree to consult', () => {
    const serves = buildAppRouteIndex(join(repoRoot, 'absent'));
    expect(serves('/anything/at/all')).toBe(true);
    expect(
      firstPartyDeadRouteFailure(
        { status: 404, url: url('/app/releases/rel_1') },
        { baseUrl: BASE_URL, route: '/app/links', servesRoute: serves }
      )
    ).toBeNull();
  });

  it('names the URL and the requesting page in the lane message', () => {
    expect(
      describeDeadInternalRoute({
        status: 404,
        url: url('/app/releases/screen-cert-release-1'),
        page: '/app/links',
      })
    ).toBe(
      'HTTP 404 from http://127.0.0.1:3100/app/releases/screen-cert-release-1 requested by /app/links: no app route serves that path'
    );
  });
});

describe('dead route page watcher', () => {
  it('records only the dead first-party route and leaves 5xx to its own arm', () => {
    const recorded = [];
    const handlers = {};
    const page = { on: (event, handler) => (handlers[event] = handler) };
    watchDeadInternalRoutes(page, recorded, {
      baseUrl: BASE_URL,
      route: '/app/links',
      repoRoot,
    });
    for (const response of [
      { status: 404, url: url('/app/releases/rel_1') },
      { status: 404, url: url('/app/links') },
      { status: 503, url: url('/app/releases/rel_1') },
    ])
      handlers.response(response);
    expect(recorded).toEqual([
      {
        type: 'dead-internal-route',
        status: 404,
        url: url('/app/releases/rel_1'),
        page: '/app/links',
      },
    ]);
  });
});

describe('dead route failures block the capture', () => {
  const context = { route: '/app/links', baseUrl: BASE_URL };

  it('blocks a dead-internal-route on an app capture', () => {
    expect(
      isBlockingCaptureRuntimeFailure(
        {
          type: 'dead-internal-route',
          status: 404,
          url: url('/app/releases/rel_1'),
          page: '/app/links',
        },
        context
      )
    ).toBe(true);
  });

  it('still ignores the API 5xx noise it always ignored', () => {
    expect(
      isBlockingCaptureRuntimeFailure(
        { type: 'http-5xx', status: 503, url: url('/api/analytics') },
        context
      )
    ).toBe(false);
  });
});

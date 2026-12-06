// ci-lane: script-contract-node
// The reviewed redirect aliases (redirect-aliases.mjs) and how the gate
// counts a load by where it landed (COV-02, prod audit 2026-11-28).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pageFindings, productReady, routeCoverage } from './ready-gate.mjs';
import {
  CONDITIONAL_SCREENS,
  finalUrlOf,
  JUDGED_ROUTE,
  landingPath,
  REDIRECT_ALIASES,
} from './redirect-aliases.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const io = {
  read: p =>
    existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : null,
};
const inventory = JSON.parse(
  io.read('docs/product/generated/artist-launch-inventory.json')
);
const now = Date.parse('2026-11-08T03:00:00Z');
const clean = (route, identity) => ({
  route,
  url: route,
  finalUrl: route,
  identity,
  viewport: 'desktop',
  status: 200,
  cls: 0.01,
  lcpMs: 900,
  longestTaskMs: 50,
  loadMs: 1200,
  consoleErrors: [],
  failedRequests: [],
});
const receipt = pages => ({
  origin: 'https://jov.ie',
  sha: 'abc',
  at: '2026-11-08T02:00:00Z',
  routes: ['/', '/app'],
  pages,
});

test('a load records its path on the crawled host and the whole address elsewhere', () => {
  assert.equal(
    finalUrlOf('https://jov.ie/app/chat?x=1', 'jov.ie'),
    '/app/chat?x=1'
  );
  assert.equal(
    finalUrlOf('https://accounts.example.com/sign-in', 'jov.ie'),
    'https://accounts.example.com/sign-in'
  );
  assert.equal(landingPath('/app/ov/people/'), '/app/admin/people');
});

// COV-02 (prod audit 2026-11-28): a redirect is not a rendered page.
const signedInAt = (route, finalUrl, extra = {}) => ({
  ...clean(route, 'signed-in'),
  url: route,
  finalUrl,
  ...extra,
});
const appReceipt = (routes, pages) => ({
  ...receipt([clean('/', 'stranger'), ...pages]),
  routes: ['/', ...routes],
});

test('a signed-in /app load that landed on another page is not covered and is a finding', () => {
  const page = signedInAt('/app/settings/account', '/app/chat');
  assert.deepEqual(
    pageFindings(page).map(f => [f.kind, f.detail]),
    [['unexpected-redirect', 'landed on /app/chat, not /app/settings/account']]
  );
  const r = productReady(appReceipt(['/app/settings/account'], [page]), {
    now,
  });
  assert.equal(r.ready, false);
  assert.match(r.reasons.join(), /1 page routes not crawled/);
  const cov = routeCoverage(appReceipt(['/app/settings/account'], [page]));
  assert.deepEqual(cov.notCovered, [
    {
      route: '/app/settings/account',
      kind: 'redirected',
      reason: 'not covered: landed on /app/chat',
    },
  ]);
});

test('an admin page that sent the non-admin test identity to /app is not covered (needs admin identity), never a pass', () => {
  const pages = [
    // next.config sends /app/admin/* to /app/ov/*; admin/layout.tsx then
    // sends a non-admin to /app.
    signedInAt('/app/admin/costs', '/app'),
    signedInAt('/app/admin/costs', '/app', { viewport: 'phone' }),
    // An alias whose target is an admin page bounces the same way.
    signedInAt('/app/feature-flags', '/app'),
    // An admin who gets there lands on /app/ov/activity: that is the page.
    signedInAt('/app/admin/activity', '/app/ov/activity'),
  ];
  const rec = appReceipt(
    ['/app/admin/costs', '/app/feature-flags', '/app/admin/activity'],
    pages
  );
  assert.deepEqual(pageFindings(pages[0]), []);
  const cov = routeCoverage(rec);
  assert.deepEqual(cov.covered, ['/', '/app/admin/activity']);
  assert.deepEqual(
    cov.notCovered.map(n => [n.route, n.kind, n.reason]),
    [
      [
        '/app/admin/costs',
        'needs-admin',
        'not covered (needs admin identity): the test identity was sent to /app',
      ],
      [
        '/app/feature-flags',
        'needs-admin',
        'not covered (needs admin identity): the test identity was sent to /app',
      ],
    ]
  );
  const r = productReady(rec, { now });
  assert.equal(r.ready, false);
  assert.match(r.reasons.join(), /2 page routes not crawled/);
  assert.match(r.reasons.join(), /2 need an admin identity/);
});

test('a reviewed alias that landed on its declared target is redirected as expected', () => {
  const pages = [
    signedInAt('/app/settings', '/app/settings/account'),
    // A chain: /app/dashboard/audience -> /app/audience -> /app/contacts.
    signedInAt('/app/dashboard/audience', '/app/contacts?tab=audience'),
    // The same alias landing elsewhere is a failure, not a pass.
    signedInAt('/app/threads', '/app/library'),
  ];
  const rec = appReceipt(
    ['/app/settings', '/app/dashboard/audience', '/app/threads'],
    pages
  );
  const cov = routeCoverage(rec);
  assert.deepEqual(cov.redirectedAsExpected, [
    '/app/dashboard/audience',
    '/app/settings',
  ]);
  assert.deepEqual(
    cov.notCovered.map(n => n.route),
    ['/app/threads']
  );
  assert.deepEqual(
    pageFindings(pages[2]).map(f => f.detail),
    ['landed on /app/library, not /app/threads (reviewed alias of /app/chats)']
  );
});

test('a signed-in /app load with no recorded final URL proves nothing', () => {
  const { finalUrl, ...page } = clean('/app', 'signed-in');
  assert.equal(finalUrl, '/app');
  const cov = routeCoverage(appReceipt(['/app'], [page]));
  assert.deepEqual(cov.notCovered, [
    {
      route: '/app',
      kind: 'other',
      reason: 'not covered: no final URL was recorded',
    },
  ]);
});

// COV-02: the reviewed alias list is derived from, and pinned to, the repo.
/** The argument text of every redirect()/permanentRedirect() call in src. */
function redirectArgs(src) {
  const out = [];
  const re = /\b(?:permanentRedirect|redirect)\(/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    for (; i < src.length && depth; i += 1) {
      if (src[i] === '(') depth += 1;
      else if (src[i] === ')') depth -= 1;
    }
    out.push(src.slice(start, i - 1));
  }
  return out;
}

test('every /app redirect stub and next.config /app redirect is a reviewed alias pinned to what it sends', () => {
  const routesTs = io.read('apps/web/constants/routes.ts');
  const constant = name =>
    routesTs.match(new RegExp(`\\b${name}:\\s*'([^']+)'`))?.[1];
  const builders = {
    buildAdminPeopleHref: constant('ADMIN_PEOPLE'),
    buildAdminGrowthHref: constant('ADMIN_GROWTH'),
  };
  const sent = (arg, src) => {
    const builder = Object.keys(builders).find(b => arg.startsWith(`${b}(`));
    if (builder) return [builders[builder]];
    let refs = [...arg.matchAll(/APP_ROUTES\.([A-Z_]+)/g)].map(m => m[1]);
    // redirect(localHelper(...)): what the helper in the same file returns.
    const helper = arg.match(/^(\w+)\(/)?.[1];
    if (!refs.length && helper) {
      const body = src.slice(src.indexOf(`function ${helper}(`));
      const end = body.indexOf('\n}\n');
      refs = [...body.slice(0, end).matchAll(/APP_ROUTES\.([A-Z_]+)/g)].map(
        m => m[1]
      );
    }
    return refs.map(constant);
  };
  const cfg = io.read('apps/web/next.config.js');
  const redirectsBlock = cfg.slice(
    cfg.indexOf('async redirects()'),
    cfg.indexOf('async rewrites()')
  );
  const nextRedirects = new Map(
    [
      ...redirectsBlock.matchAll(
        /source:\s*'([^']+)',\s*destination:\s*'([^']+)'/g
      ),
    ].map(m => [m[1], m[2]])
  );
  const sources = new Map(
    inventory.inventory
      .filter(i => i.kind === 'page' && JUDGED_ROUTE.test(i.route))
      .map(i => [i.route, i.source])
  );
  const declared = r => [REDIRECT_ALIASES[r]].flat().map(landingPath).sort();
  const want = new Map();
  for (const [route, file] of sources) {
    if (nextRedirects.has(route)) {
      want.set(route, [landingPath(nextRedirects.get(route))]);
      continue;
    }
    const src = io.read(file);
    const args = redirectArgs(src ?? '');
    if (!args.length || Object.hasOwn(CONDITIONAL_SCREENS, route)) continue;
    want.set(route, [...new Set(args.flatMap(a => sent(a, src)))]);
  }
  for (const [route, targets] of want) {
    assert.ok(
      Object.hasOwn(REDIRECT_ALIASES, route),
      `${route} redirects but is not a reviewed alias`
    );
    assert.ok(targets.length && targets.every(Boolean), `${route} target`);
    assert.deepEqual(
      declared(route),
      targets.map(landingPath).sort(),
      `${route} is declared to land where its source no longer sends it`
    );
  }
  for (const route of Object.keys(REDIRECT_ALIASES))
    assert.ok(want.has(route), `${route} is declared but no longer redirects`);
  for (const [route, file] of Object.entries(CONDITIONAL_SCREENS)) {
    assert.equal(sources.get(route), file, route);
    assert.ok(redirectArgs(io.read(file)).length, `${route} redirects`);
  }
});

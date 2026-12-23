import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  bindings,
  boundHome,
  greenOldBaselineScreen,
  redNewUnboundRoute,
  redNewUnlistedPage,
  redScreenStopsMatching,
  unbound,
} from './looks-right.fixtures.mjs';
import { main } from './looks-right.mjs';
import {
  bindingRouteFor,
  checkLooksRight,
  goldenPathScreens,
  looksRightHolds,
  routeVerdict,
  screenRoutesForIssue,
} from './looks-right-lib.mjs';

describe('looks-right ratchet fixtures', () => {
  test('green: an old baseline screen never blocks a merge', () => {
    assert.deepEqual(checkLooksRight(greenOldBaselineScreen).errors, []);
  });
  test('red: a new route with no design fails', () => {
    const { errors } = checkLooksRight(redNewUnboundRoute);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /\/launch-week has no passing looks-right verdict/);
  });
  test('red: a new marketing page no binding covers fails', () => {
    const { errors } = checkLooksRight(redNewUnlistedPage);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /not covered by any pen-bindings.json route/);
  });
  test('red: a screen that passed and stops matching fails', () => {
    const { errors } = checkLooksRight(redScreenStopsMatching);
    assert.equal(errors.length, 1);
    assert.match(
      errors[0],
      /^\/ looked right on the base branch and now does not/
    );
  });
});

describe('baseline only shrinks', () => {
  const b = greenOldBaselineScreen;
  test('adding a route to the baseline fails', () => {
    const { errors } = checkLooksRight({
      ...redNewUnboundRoute,
      baseline: {
        ...b.baseline,
        routes: { ...b.baseline.routes, '/launch-week': 'no-design' },
      },
    });
    assert.deepEqual(errors, [
      'baseline gained /launch-week; docs/design-system/looks-right.baseline.json can only shrink',
    ]);
  });
  test('a baseline entry that now passes must be removed', () => {
    const passing = bindings({
      ...b.bindings.routes,
      '/pricing': {
        ...boundHome,
        sources: ['apps/web/app/(marketing)/pricing/*'],
      },
    });
    const { errors } = checkLooksRight({ ...b, bindings: passing });
    assert.match(errors[0], /\/pricing now looks right; remove it/);
  });
  test('a baseline entry for a removed route is stale', () => {
    const { errors } = checkLooksRight({
      ...b,
      bindings: bindings({ '/': boundHome }),
    });
    assert.match(
      errors[0],
      /baseline lists \/pricing, which is not in pen-bindings.json/
    );
  });
  test('removing a passing binding while its sources remain fails', () => {
    const { errors } = checkLooksRight({
      ...b,
      bindings: bindings({ '/pricing': b.bindings.routes['/pricing'] }),
      trackedFiles: ['apps/web/app/(home)/page.tsx'],
    });
    assert.match(errors[0], /binding was removed while its sources remain/);
  });
  test('a stale verdict in the baseline fails until refreshed', () => {
    const { errors } = checkLooksRight({
      ...b,
      baseline: { ...b.baseline, routes: { '/pricing': 'differs' } },
    });
    assert.match(errors[0], /is no-design but the baseline says differs/);
  });
  test('baseline schema is checked', () => {
    assert.match(
      checkLooksRight({ ...b, baseline: { routes: {} } }).errors[0],
      /schema/
    );
    assert.match(
      checkLooksRight({
        ...b,
        baseline: { ...b.baseline, routes: { '/pricing': 'matches' } },
      }).errors[0],
      /differs or no-design/
    );
  });
});

describe('routeVerdict', () => {
  const doc = bindings({ '/': boundHome, '/pricing': unbound(['x']) });
  test('three verdicts, only matches passes', () => {
    assert.equal(routeVerdict('/', doc).verdict, 'matches');
    assert.equal(routeVerdict('/pricing', doc).verdict, 'no-design');
    assert.equal(routeVerdict('/nope', doc).verdict, 'no-design');
    const unenforced = bindings({ '/': { ...boundHome, enforce: false } });
    assert.equal(routeVerdict('/', unenforced).verdict, 'differs');
  });
  test('a failing live row against the approved node makes it differ', () => {
    const receipt = {
      frames: [
        {
          route: '/',
          penNodeId: 'data-section=hero',
          sectionId: 'landing/homepage',
          viewport: 1440,
          verdict: 'fail',
          reason: 'ssim',
        },
      ],
    };
    const v = routeVerdict('/', doc, { receipt });
    assert.equal(v.verdict, 'differs');
    assert.match(v.reason, /landing\/homepage@1440 \(ssim\)/);
  });
  test('a row against a reference node (not the approved design) is ignored', () => {
    const receipt = {
      frames: [{ route: '/', penNodeId: 'cukwe', verdict: 'fail' }],
    };
    assert.equal(routeVerdict('/', doc, { receipt }).verdict, 'matches');
  });
});

test('bindingRouteFor prefers exact routes, then the fewest dynamic segments', () => {
  const doc = bindings({
    '/pricing': unbound(['x']),
    '/[username]': unbound(['y']),
    '/[username]/[slug]': unbound(['z']),
    '/blog/[slug]': unbound(['w']),
  });
  assert.equal(bindingRouteFor('/pricing', doc), '/pricing');
  assert.equal(bindingRouteFor('/testartist?claim=1', doc), '/[username]');
  assert.equal(bindingRouteFor('/tim/take-me-over', doc), '/[username]/[slug]');
  assert.equal(bindingRouteFor('/blog/hello', doc), '/blog/[slug]');
  assert.equal(bindingRouteFor('/a/b/c', doc), null);
});

test('goldenPathScreens carries both verdicts per screen', () => {
  const doc = bindings({ '/': boundHome, '/pricing': unbound(['x']) });
  const screens = goldenPathScreens({
    manifest: {
      frames: [
        { sectionId: 'landing/homepage', route: '/' },
        { sectionId: 'checkout/pricing', route: '/pricing' },
        { sectionId: 'chat/app-chat', route: '/app/chat' },
      ],
    },
    bindings: doc,
    certReceipts: [
      { surface: 'landing', status: 'passed' },
      { surface: 'checkout', status: 'failed' },
    ],
  });
  assert.deepEqual(
    screens.map(s => [s.screen, s.works, s.looksRight]),
    [
      ['landing/homepage', 'passed', 'matches'],
      ['checkout/pricing', 'failed', 'no-design'],
      ['chat/app-chat', 'missing', 'no-design'],
    ]
  );
});

describe('issue closer holds', () => {
  const doc = bindings({
    '/': boundHome,
    '/pricing': unbound(['apps/web/app/(marketing)/pricing/*']),
    '/[username]': unbound(['apps/web/app/[username]/*']),
  });
  test('a screen issue named in the title is held until it looks right', () => {
    const holds = looksRightHolds(
      { title: 'DS swarm: /pricing (pricing)' },
      doc
    );
    assert.equal(holds.length, 1);
    assert.match(holds[0], /Looks right is no-design for \/pricing/);
  });
  test('a passing screen is not held', () => {
    assert.deepEqual(
      looksRightHolds({ title: 'Homepage 10x round 1' }, doc),
      []
    );
    assert.deepEqual(
      screenRoutesForIssue({ title: 'Homepage 10x round 1' }, doc),
      ['/']
    );
  });
  test('an unrelated issue is not a screen issue', () => {
    assert.deepEqual(
      looksRightHolds({ title: 'Fix /api/chat timeout' }, doc),
      []
    );
  });
  test('validation-required: looks-right holds the touched screens', () => {
    const holds = looksRightHolds(
      {
        title: 'profile polish',
        description: 'validation-required: looks-right',
        files: [
          'apps/web/app/[username]/page.tsx',
          'apps/web/app/[username]/page.test.tsx',
        ],
      },
      doc
    );
    assert.equal(holds.length, 1);
    assert.match(holds[0], /\/\[username\]/);
  });
  test('unreadable bindings name no screen', () => {
    assert.deepEqual(looksRightHolds({ title: '/pricing' }, null), []);
  });
});

test('the committed baseline passes the check on this repo', () => {
  const lines = [];
  const errs = [];
  assert.equal(
    main(['check'], { out: l => lines.push(l), err: l => errs.push(l) }),
    0,
    errs.join('\n')
  );
  assert.match(lines.at(-1), /screens look right; baseline holds/);
});

test('an unresolvable --base fails closed instead of skipping the comparison', () => {
  const errs = [];
  assert.equal(
    main(['check', '--base', 'origin/no-such-branch-jov-17939'], {
      out: () => {},
      err: l => errs.push(l),
    }),
    1
  );
  assert.match(
    errs.join('\n'),
    /base origin\/no-such-branch-jov-17939 is not in this checkout/
  );
});

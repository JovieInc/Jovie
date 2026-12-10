// Collected by this registered census suite, without another CI test entry.
import './retained-surface-evidence.cases.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';
import {
  CENSUS_PATH,
  checkCensus,
  discoverPages,
  expandCensus,
  summarizeCensus,
  validateCensus,
} from '../../design-surface-census.mjs';
import {
  buildAffectedTestPlan,
  buildSelectedTestCommands,
} from '../../run-affected-tests.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const now = Date.parse('2026-10-22T04:36:00Z');
const start = '2026-10-15T04:36:00Z';
function fixture() {
  return {
    schema: 'jovie.design-surface-census/v1',
    startedAt: start,
    groups: [
      {
        id: 'pricing',
        area: 'marketing',
        owner: '@itstimwhite',
        issue: 'JOV-8097',
        importance: { acquisition: 3, revenue: 3, usage: 3 },
        status: 'holdout',
        expectedOwners: ['apps/web/components/site/PublicPageShell.tsx'],
        remainingScope: 'Certify pricing',
        divergence: 'Minimal footer',
        evidence: { kind: 'source-audit', at: start, ref: 'before' },
        sources: ['apps/web/app/(marketing)/pricing/page.tsx'],
      },
    ],
    excluded: { reason: 'Internal fixtures', sources: [] },
    transitions: [],
  };
}
const pageSources = census => expandCensus(census).map(row => row.source);
function complete(census, at = '2026-10-21T04:36:00Z') {
  for (const group of census.groups) {
    group.status = 'canonical';
    group.evidence = { kind: 'certification', at, ref: 'exact-build-render' };
    for (const source of group.sources)
      census.transitions.push({
        source,
        from: 'holdout',
        to: 'canonical',
        at,
        evidence: 'exact-build-render',
      });
  }
  return census;
}

test('the checked-in census covers the real page tree, including explicit fixtures', () => {
  const census = JSON.parse(
    readFileSync(new URL(CENSUS_PATH, `file://${root}`), 'utf8')
  );
  const rows = validateCensus(census, discoverPages(root));
  assert.deepEqual(checkCensus(root, 'HEAD').rows, rows);
  assert.ok(rows.length > 150);
  assert.equal(rows.find(row => row.id === 'pricing').route, '/pricing');
});

test('new pages, duplicate registrations and hidden existing surfaces fail closed', () => {
  const census = fixture();
  assert.throws(
    () =>
      validateCensus(
        census,
        [...pageSources(census), 'apps/web/app/new/page.tsx'],
        null,
        now
      ),
    /every page/
  );
  const duplicate = structuredClone(census);
  duplicate.excluded.sources = pageSources(census);
  assert.throws(
    () => validateCensus(duplicate, pageSources(census), null, now),
    /production pages/
  );
  const hidden = structuredClone(census);
  hidden.excluded.sources = pageSources(census);
  hidden.groups = [];
  assert.throws(
    () => validateCensus(hidden, pageSources(census), census, now),
    /production pages/
  );
});

test('every surface needs an accountable issue, owners, evidence and valid importance', () => {
  for (const field of ['issue', 'owner', 'remainingScope', 'divergence']) {
    const census = fixture();
    census.groups[0][field] = '';
    assert.throws(() => validateCensus(census, pageSources(census), null, now));
  }
  const census = fixture();
  census.groups[0].importance.revenue = 0;
  assert.throws(
    () => validateCensus(census, pageSources(census), null, now),
    /importance/
  );
  census.groups[0].importance.revenue = 3;
  census.groups[0].status = 'canonical';
  assert.throws(
    () => validateCensus(census, pageSources(census), null, now),
    /not certification/
  );
});

test('the ratchet rejects regression, weight dilution and rewritten history', () => {
  const old = complete(fixture());
  const current = structuredClone(old);
  current.groups[0].status = 'migrating';
  current.transitions.push({
    source: pageSources(old)[0],
    from: 'canonical',
    to: 'migrating',
    at: new Date(now).toISOString(),
    evidence: 'regression',
  });
  assert.throws(
    () => validateCensus(current, pageSources(current), old, now),
    /canonical regression/
  );
  const diluted = structuredClone(old);
  diluted.groups[0].importance.revenue = 1;
  assert.throws(
    () => validateCensus(diluted, pageSources(diluted), old, now),
    /baseline work weights/
  );
  const rewritten = structuredClone(old);
  rewritten.transitions[0].evidence = 'rewritten';
  assert.throws(
    () => validateCensus(rewritten, pageSources(rewritten), old, now),
    /append-only/
  );
  const migrating = fixture();
  migrating.groups[0].status = 'migrating';
  assert.throws(
    () => validateCensus(fixture(), pageSources(migrating), migrating, now),
    /new holdout/
  );
});

test('promotions require observed transitions; exception approval expires', () => {
  const old = fixture();
  const current = complete(fixture());
  assert.equal(
    validateCensus(current, pageSources(current), old, now).length,
    1
  );
  current.transitions = [];
  assert.throws(
    () => validateCensus(current, pageSources(current), old, now),
    /transition evidence/
  );
  const exception = fixture();
  exception.groups[0].status = 'intentional_exception';
  assert.throws(
    () => validateCensus(exception, pageSources(exception), null, now),
    /exception/
  );
  exception.groups[0].exception = {
    approvedBy: 'Tim',
    reason: 'Scoped identity treatment',
    reviewAt: '2026-10-23T00:00:00Z',
  };
  validateCensus(exception, pageSources(exception), null, now);
  exception.groups[0].exception.reviewAt = start;
  assert.throws(
    () => validateCensus(exception, pageSources(exception), null, now),
    /expired/
  );
});

test('genuinely new holdouts are allowed, declared and counted', () => {
  const old = fixture();
  const current = fixture();
  const source = 'apps/web/app/new/page.tsx';
  current.groups[0].sources.push(source);
  assert.throws(
    () => validateCensus(current, pageSources(current), old, now),
    /introduction event/
  );
  current.transitions.push({
    source,
    from: null,
    to: 'holdout',
    at: new Date(now - 1000).toISOString(),
    evidence: 'New screen declaration',
  });
  validateCensus(current, pageSources(current), old, now);
  assert.equal(summarizeCensus(current, now).rolling24h.introducedHoldouts, 1);
});

test('rolling windows exclude their boundary and ETA waits for real throughput', () => {
  const census = complete(fixture());
  assert.equal(summarizeCensus(census, now).rolling24h.canonicalized, 0);
  assert.equal(summarizeCensus(census, now).rolling7d.canonicalized, 1);
  assert.match(summarizeCensus(census, now).eta.reason, /Insufficient/);
  assert.throws(
    () => validateCensus(census, pageSources(census), null, Date.parse(start)),
    /observed|evidence/
  );
  census.groups[0].sources.push(
    'apps/web/app/b/page.tsx',
    'apps/web/app/c/page.tsx'
  );
  census.transitions = [];
  complete(census);
  const remaining = structuredClone(fixture().groups[0]);
  remaining.id = 'remaining';
  remaining.sources = ['apps/web/app/remaining/page.tsx'];
  census.groups.push(remaining);
  const summary = summarizeCensus(census, now);
  assert.equal(summary.total, 4);
  assert.equal(summary.canonicalPercent, 75);
  assert.equal(summary.remainingWeight, 9);
  assert.equal(summary.rolling7d.completedWeight, 27);
  assert.equal(summary.eta.days, 7 / 3);
  assert.deepEqual(summary.eta.rangeDays, [14 / 9, 14 / 3]);
});

test('a renewal that touches only evidence entries selects the census validator', () => {
  const entry =
    'apps/web/data/designSystem/surfaceCensus.evidence/pricing/apps__web__components__site__MarketingFooter.tsx.json';
  const plan = buildAffectedTestPlan([entry]);
  assert.equal(plan.mode, 'selected');
  assert.equal(plan.censusValidation, true);
  assert.ok(
    plan.scriptVitestTests.includes(
      'scripts/lib/__tests__/design-surface-census.test.mjs'
    )
  );
  assert.ok(
    buildSelectedTestCommands(plan, '2').some(
      ([cmd, args]) =>
        cmd === 'node' && args[0] === 'scripts/design-surface-census.mjs'
    )
  );
  // Unrelated data JSON keeps its own handling.
  assert.equal(
    buildAffectedTestPlan(['apps/web/data/designSystem/other.json'])
      .censusValidation,
    false
  );
});

// 2026-12-10 (#28703, #28839, #28739): the census a head is judged against is
// the one at its fork point. Judging it against live main made main's own
// landing redden every branch forked before it, for an edit the branch never
// made. TIM-248 defect 4.
test('a branch forked before main appended a transition is not a history rewrite', () => {
  const repo = mkdtempSync(join(tmpdir(), 'census-fork-'));
  try {
    // Hermetic: the runner's global identity and signing config must not decide
    // whether a fixture commit succeeds.
    const git = (...args) =>
      execFileSync('git', args, {
        maxBuffer: 64 * 1024 * 1024,
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: join(repo, '.gitconfig'),
          GIT_CONFIG_SYSTEM: '/dev/null',
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
        },
      }).trim();
    const write = (path, body) => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), body);
    };
    const censusFile = (groups, transitions) =>
      write(
        CENSUS_PATH,
        `${JSON.stringify(
          {
            schema: 'jovie.design-surface-census/v1',
            startedAt: start,
            groups,
            excluded: { reason: 'Internal fixtures', sources: [] },
            transitions,
          },
          null,
          2
        )}\n`
      );
    const group = (id, source) => ({
      id,
      area: 'marketing',
      owner: '@itstimwhite',
      issue: 'JOV-8097',
      importance: { acquisition: 3, revenue: 3, usage: 3 },
      status: 'holdout',
      expectedOwners: ['apps/web/components/site/Shell.tsx'],
      remainingScope: 'Certify',
      divergence: 'Minimal footer',
      evidence: { kind: 'source-audit', at: start, ref: 'before' },
      sources: [source],
    });
    const pricing = group('pricing', 'apps/web/app/pricing/page.tsx');

    git('init', '--quiet');
    write('apps/web/components/site/Shell.tsx', 'export const Shell = 1;');
    write('apps/web/app/pricing/page.tsx', 'export default 1;');
    censusFile([pricing], []);
    git('add', '.');
    git('commit', '--quiet', '-m', 'census');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('branch', '--quiet', 'feature');

    // Another PR lands on main: a new surface plus its introduction event.
    write('apps/web/app/later/page.tsx', 'export default 2;');
    censusFile(
      [group('later', 'apps/web/app/later/page.tsx'), pricing],
      [
        {
          source: 'apps/web/app/later/page.tsx',
          from: null,
          to: 'holdout',
          at: '2026-10-16T04:36:00Z',
          evidence: 'source-audit',
        },
      ]
    );
    git('add', '-A');
    git('commit', '--quiet', '-m', 'add later surface');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');

    // The branch forked before that landing and edits nothing.
    git('checkout', '--quiet', 'feature');
    assert.equal(checkCensus(repo, 'origin/main').rows.length, 1);

    // Its own deletion of a transition it inherited is still a rewrite.
    censusFile([pricing], []);
    censusFile(
      [pricing],
      [
        {
          source: 'apps/web/app/pricing/page.tsx',
          from: null,
          to: 'holdout',
          at: '2026-10-16T04:36:00Z',
          evidence: 'source-audit',
        },
      ]
    );
    git('commit', '--quiet', '-am', 'own history');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const fork = git('rev-parse', 'HEAD');
    write(
      CENSUS_PATH,
      readFileSync(join(repo, CENSUS_PATH), 'utf8').replace(
        /"transitions": \[[\s\S]*?\n  \]/,
        '"transitions": []'
      )
    );
    git('commit', '--quiet', '-am', 'drop inherited history');
    assert.throws(
      () => checkCensus(repo, fork),
      /Transition history is append-only/
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

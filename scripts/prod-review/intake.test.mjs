/**
 * Unit tests for the production page reviewer's run config and its Linear
 * intake: one deduped issue per red rule, resolved when the rule is green.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isValidRemediationKey } from '../lib/linear-issue-intake.mjs';
import {
  applyIntake,
  issueDescription,
  issueTitle,
  PROD_REVIEW_KEYS,
  planIntake,
  runIntake,
} from './intake.mjs';
import { loadConfig } from './review.mjs';

test('config: production review stays within 25 page loads and covers the public routes', () => {
  const config = loadConfig();
  const planned =
    config.routes.length + config.probes.length + config.discover.max + 1;
  assert.ok(
    config.maxPageLoads <= 25 && planned <= config.maxPageLoads,
    `${planned} planned loads`
  );
  const paths = config.routes.map(r => r.path);
  for (const p of [
    '/',
    '/pricing',
    '/brand',
    '/integrations',
    '/playlists',
    '/legal/terms',
    '/legal/privacy',
  ])
    assert.ok(paths.includes(p), p);
  assert.ok(
    config.routes.some(
      r => r.kind === 'artist' && r.path.split('/').length === 2
    ),
    'a public profile'
  );
  assert.ok(
    config.routes.some(
      r => r.kind === 'artist' && r.path.split('/').length === 3
    ),
    'a release page'
  );
  assert.ok(config.discover.prefixes.includes('/solutions/'));
  assert.ok(config.probes.length >= 1);
});

// --- intake ---------------------------------------------------------------

const report = results => ({
  base: 'https://jov.ie',
  checkedAt: '2026-11-28T00:00:00Z',
  results,
});
const red = rule => ({
  rule,
  title: `t ${rule}`,
  checked: 3,
  findings: [{ rule, url: 'https://jov.ie/brand', message: 'bad' }],
});
const green = (rule, extra = {}) => ({
  rule,
  title: `t ${rule}`,
  checked: 3,
  findings: [],
  ...extra,
});

test('intake: one upsert per red rule; green resolves only when the rule actually checked pages', () => {
  const plan = planIntake(
    report([
      red('prod-review-one-header'),
      green('prod-review-one-footer'),
      green('prod-review-colors', { checked: 0 }),
      { ...red('prod-review-claims'), crashed: true },
    ])
  );
  assert.equal(plan.verdict, 'red');
  assert.deepEqual(
    plan.upserts.map(r => r.rule),
    ['prod-review-one-header', 'prod-review-claims']
  );
  assert.deepEqual(plan.resolves, ['prod-review-one-footer']);
  assert.equal(
    planIntake(report([green('prod-review-one-footer')])).verdict,
    'green'
  );
  assert.equal(planIntake({}).verdict, 'unmeasured');
  assert.throws(
    () => planIntake(report([red('made-up-rule')])),
    /Unknown production review rules/
  );
});

test('intake: every rule key is a valid remediation key and titles are stable per rule', () => {
  for (const key of PROD_REVIEW_KEYS)
    assert.ok(isValidRemediationKey(key), key);
  const r = red('prod-review-one-header');
  assert.equal(
    issueTitle(r),
    'P1: production page review: t prod-review-one-header (prod-review-one-header)'
  );
  const body = issueDescription(r, report([r]), {
    runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    sha: 'a'.repeat(40),
  });
  assert.match(body, /- https:\/\/jov\.ie\/brand: bad/);
  assert.match(
    body,
    /node scripts\/prod-review\/review\.mjs --rules prod-review-one-header/
  );
});

test('intake: the kill switch makes it a dry run and a missing Linear key fails loudly', async () => {
  const plan = planIntake(report([red('prod-review-one-header')]));
  const saved = { ...process.env };
  try {
    process.env.REMEDIATION_TRIGGERS_DISABLED = 'true';
    const dry = await applyIntake(plan, report([]), {
      fetchImpl: () => assert.fail('no network in a dry run'),
    });
    assert.equal(dry.ok, true);
    assert.deepEqual(dry.upserts, ['prod-review-one-header']);
    delete process.env.REMEDIATION_TRIGGERS_DISABLED;
    delete process.env.LINEAR_API_KEY;
    const dir = mkdtempSync(join(tmpdir(), 'prod-review-intake-'));
    writeFileSync(
      join(dir, 'r.json'),
      JSON.stringify(report([red('prod-review-one-header')]))
    );
    await assert.rejects(
      runIntake({ env: { PROD_REVIEW_REPORT: join(dir, 'r.json') } }),
      /intake failed for 1 issue\(s\): missing_linear_api_key/
    );
  } finally {
    process.env = saved;
  }
});

test('intake: retries both close lookups after a transport error', async t => {
  const titleSearch = 'FindIssueToClose';
  const labelSearch = 'FindOpenIssueByRemediationLabel';
  for (const failedQuery of [titleSearch, labelSearch]) {
    await t.test(failedQuery, async t => {
      const apiKey = process.env.LINEAR_API_KEY;
      const disabled = process.env.REMEDIATION_TRIGGERS_DISABLED;
      process.env.LINEAR_API_KEY = 'prod-review-test-key';
      delete process.env.REMEDIATION_TRIGGERS_DISABLED;
      t.after(() => {
        if (apiKey === undefined) delete process.env.LINEAR_API_KEY;
        else process.env.LINEAR_API_KEY = apiKey;
        if (disabled !== undefined)
          process.env.REMEDIATION_TRIGGERS_DISABLED = disabled;
      });
      const queries = [];
      const plan = planIntake(report([green('prod-review-one-footer')]));
      const result = await applyIntake(plan, report([]), {
        fetchImpl: async (_url, options) => {
          const { query } = JSON.parse(String(options.body));
          const name = /query (\w+)/.exec(query)?.[1];
          queries.push(name);
          if (
            name === failedQuery &&
            queries.indexOf(name) === queries.length - 1
          )
            throw new TypeError('fetch failed');
          return Response.json({
            data: {
              team: { states: { nodes: [] }, labels: { nodes: [] } },
              issues: { nodes: [] },
            },
          });
        },
      });
      assert.equal(result.ok, true);
      assert.deepEqual(result.results, [
        { ok: true, action: 'noop', reason: 'none_open' },
      ]);
      assert.deepEqual(
        queries,
        failedQuery === titleSearch
          ? [titleSearch, titleSearch, labelSearch]
          : [titleSearch, labelSearch, titleSearch, labelSearch]
      );
    });
  }
});

import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import {
  advisoryIds,
  classifySecurityPr,
  dependabotBumps,
  greenSinceMs,
  isSecurityJumpPr,
  matchingAlerts,
  maxSeverity,
  planLabelChanges,
  reachesVersion,
  SECURITY_GREEN_TO_MERGE_BUDGET_S,
  securityFastTrackBreaches,
  securitySeverity,
  securitySource,
} from '../security-fast-track.mjs';

const now = Date.parse('2026-12-18T18:00:00.000Z');
const minutesAgo = minutes => new Date(now - minutes * 60_000).toISOString();
const dependabot = (extra = {}) => ({
  number: 29201,
  title: 'deps-dev(deps-dev): bump vite from 8.3.7 to 8.3.8',
  body: 'Bumps [vite](https://github.com/vitejs/vite) from 8.3.7 to 8.3.8.',
  user: { login: 'dependabot[bot]' },
  head: { ref: 'dependabot/npm_and_yarn/vite-8.3.8' },
  labels: [{ name: 'dependencies' }],
  ...extra,
});
const alert = (name, severity, patched, ghsa = 'GHSA-2222-3333-4444') => ({
  state: 'open',
  security_advisory: { ghsa_id: ghsa, severity },
  security_vulnerability: {
    package: { name },
    first_patched_version: patched ? { identifier: patched } : null,
  },
});
const labels = (...names) => ({ nodes: names.map(name => ({ name })) });

describe('lane membership', () => {
  test('names each covered source', () => {
    assert.equal(securitySource(dependabot()), 'dependabot');
    assert.equal(
      securitySource({
        title:
          '[Codex Security] Authenticated users can create unbounded blobs',
        headRefName: 'codex-security/arp_4d1c',
      }),
      'codex-security'
    );
    assert.equal(
      securitySource({
        title: 'fix(security): fail closed on unsafe Git configuration',
      }),
      'fix-security'
    );
    assert.equal(
      securitySource({
        title: 'chore: bump basic-ftp',
        body: 'Fixes GHSA-r4jh-29pc-gfqr',
      }),
      'security-advisory'
    );
    assert.equal(securitySource({ title: 'feat: new page', body: '' }), null);
  });

  test('extracts advisory ids once, uppercased', () => {
    assert.deepEqual(
      advisoryIds(
        'ghsa-r4jh-29pc-gfqr and GHSA-r4jh-29pc-gfqr, GHSA-5pm8-86m8-9m6r'
      ),
      ['GHSA-R4JH-29PC-GFQR', 'GHSA-5PM8-86M8-9M6R']
    );
  });
});

describe('severity', () => {
  test('ranks critical highest and maps moderate to medium', () => {
    assert.equal(maxSeverity(['low', 'moderate', 'high']), 'high');
    assert.equal(maxSeverity(['moderate']), 'medium');
    assert.equal(maxSeverity(['critical', 'high']), 'critical');
    assert.equal(maxSeverity(['bogus']), null);
  });

  test('labels win; Codex Security branches default to high', () => {
    assert.equal(
      securitySeverity({
        labels: labels(
          'security-severity:medium',
          'security-severity:critical'
        ),
      }),
      'critical'
    );
    assert.equal(
      securitySeverity({
        headRefName: 'codex-security/arp_1',
        labels: labels(),
      }),
      'high'
    );
    assert.equal(securitySeverity({ labels: labels() }), null);
  });

  test('only high and critical in the lane jump', () => {
    assert.equal(
      isSecurityJumpPr({
        labels: labels('security-fast-track', 'security-severity:high'),
      }),
      true
    );
    assert.equal(
      isSecurityJumpPr({
        labels: labels('security-fast-track', 'security-severity:medium'),
      }),
      false
    );
    assert.equal(
      isSecurityJumpPr({ labels: labels('security-severity:critical') }),
      false
    );
    assert.equal(
      isSecurityJumpPr({
        headRefName: 'codex-security/arp_1',
        labels: labels(),
      }),
      true
    );
  });
});

describe('Dependabot alert matching', () => {
  test('reads bump targets from title and grouped bodies', () => {
    const bumps = dependabotBumps({
      title: 'chore(deps): bump the dev group with 2 updates',
      body: 'Updates `basic-ftp` from 5.0.5 to 5.1.0\nUpdates `glob` from 14.0.8 to 14.0.9',
    });
    assert.equal(bumps.get('basic-ftp'), '5.1.0');
    assert.equal(bumps.get('glob'), '14.0.9');
  });

  test('compares versions numerically and passes unparseable versions', () => {
    assert.equal(reachesVersion('8.3.8', '8.3.8'), true);
    assert.equal(reachesVersion('8.10.0', '8.9.1'), true);
    assert.equal(reachesVersion('5.1.0', '6.0.0'), false);
    assert.equal(reachesVersion(null, '6.0.0'), true);
    assert.equal(reachesVersion('5.1.0', undefined), true);
  });

  test('matches by package at or past the patched version, or by cited id', () => {
    const pr = dependabot();
    assert.equal(
      matchingAlerts(pr, [alert('vite', 'high', '8.3.8')]).length,
      1
    );
    assert.equal(
      matchingAlerts(pr, [alert('vite', 'high', '9.0.0')]).length,
      0
    );
    assert.equal(
      matchingAlerts(pr, [alert('glob', 'high', '14.0.9')]).length,
      0
    );
    assert.equal(
      matchingAlerts(pr, [
        { ...alert('vite', 'high', '8.3.8'), state: 'fixed' },
      ]).length,
      0
    );
    const cited = dependabot({ body: 'Fixes GHSA-2222-3333-4444' });
    assert.equal(
      matchingAlerts(cited, [alert('other', 'medium', null)]).length,
      1
    );
  });
});

describe('classification', () => {
  test('Dependabot takes the highest matching alert severity', () => {
    const result = classifySecurityPr(dependabot(), {
      alerts: [
        alert('vite', 'medium', '8.3.8', 'GHSA-aaaa-bbbb-cccc'),
        alert('vite', 'critical', '8.3.8'),
      ],
    });
    assert.equal(result.severity, 'critical');
    assert.equal(result.source, 'dependabot');
    assert.match(result.basis, /^alerts:/);
  });

  test('Dependabot with no open alert is low', () => {
    assert.equal(classifySecurityPr(dependabot()).severity, 'low');
  });

  test('a higher label a person set is never lowered by alerts', () => {
    const pr = dependabot({ labels: [{ name: 'security-severity:critical' }] });
    assert.equal(
      classifySecurityPr(pr, { alerts: [alert('vite', 'low', '8.3.8')] })
        .severity,
      'critical'
    );
  });

  test('Codex Security defaults to high, fix(security) to medium', () => {
    assert.equal(
      classifySecurityPr({
        title: '[Codex Security] x',
        head: { ref: 'codex-security/arp_1' },
        labels: [],
      }).severity,
      'high'
    );
    assert.equal(
      classifySecurityPr({ title: 'fix(security): y', labels: [] }).severity,
      'medium'
    );
  });

  test('non-security PRs stay out of the lane', () => {
    assert.deepEqual(classifySecurityPr({ title: 'feat: z', labels: [] }), {
      inLane: false,
      source: null,
      severity: null,
      basis: 'not-security',
    });
  });

  test('plans label writes to reach the classification', () => {
    assert.deepEqual(
      planLabelChanges(
        { labels: [{ name: 'security-severity:low' }] },
        { inLane: true, severity: 'high' }
      ),
      {
        add: ['security-fast-track', 'security-severity:high'],
        remove: ['security-severity:low'],
      }
    );
    assert.deepEqual(
      planLabelChanges(
        {
          labels: [
            { name: 'security-fast-track' },
            { name: 'security-severity:high' },
          ],
        },
        { inLane: true, severity: 'high' }
      ),
      { add: [], remove: [] }
    );
    assert.deepEqual(planLabelChanges({ labels: [] }, { inLane: false }), {
      add: [],
      remove: [],
    });
  });
});

describe('green-to-merge SLA', () => {
  const passing = completedAt => ({
    __typename: 'CheckRun',
    status: 'COMPLETED',
    conclusion: 'SUCCESS',
    completedAt,
  });
  const highPr = extra => ({
    number: 7,
    isDraft: false,
    headRefName: 'fix/x',
    labels: labels('security-fast-track', 'security-severity:high'),
    mergeStateStatus: 'CLEAN',
    contexts: [passing(minutesAgo(90)), passing(minutesAgo(70))],
    ...extra,
  });

  test('green time is the latest passing completion once required checks are green', () => {
    assert.equal(greenSinceMs(highPr()), now - 70 * 60_000);
    assert.equal(greenSinceMs(highPr({ mergeStateStatus: 'BLOCKED' })), null);
    assert.equal(
      greenSinceMs(
        highPr({ mergeStateStatus: 'BLOCKED', isInMergeQueue: true })
      ),
      now - 70 * 60_000
    );
    assert.equal(
      greenSinceMs(
        highPr({
          isDraft: true,
          contexts: [
            passing(minutesAgo(5)),
            { __typename: 'CheckRun', status: 'IN_PROGRESS' },
          ],
        })
      ),
      null
    );
    assert.equal(greenSinceMs(highPr({ contexts: [] })), null);
  });

  test('flags high/critical past the budget and skips held, red, conflicted and medium PRs', () => {
    const { rows, breaches } = securityFastTrackBreaches(
      [
        highPr(),
        highPr({ number: 8, contexts: [passing(minutesAgo(30))] }),
        highPr({
          number: 9,
          labels: labels(
            'security-fast-track',
            'security-severity:critical',
            'hold'
          ),
        }),
        highPr({ number: 10, mergeStateStatus: 'DIRTY' }),
        highPr({ number: 11, mergeStateStatus: 'BLOCKED' }),
        highPr({
          number: 12,
          labels: labels('security-fast-track', 'security-severity:medium'),
        }),
        highPr({ number: 13, isDraft: true }),
      ],
      { nowMs: now, holdLabels: ['hold'] }
    );
    assert.deepEqual(
      rows.map(row => [row.number, row.status]),
      [
        [7, 'breach'],
        [8, 'within-budget'],
        [9, 'held'],
        [10, 'conflicted'],
        [11, 'not-green'],
        [13, 'breach'],
      ]
    );
    assert.deepEqual(
      breaches.map(row => row.number),
      [7, 13]
    );
    assert.equal(breaches[0].waitedS, 70 * 60);
    assert.equal(SECURITY_GREEN_TO_MERGE_BUDGET_S, 3600);
  });
});

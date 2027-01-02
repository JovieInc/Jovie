import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildFailureEvent,
  classifyEmptyQueue,
  fetchRepoSnapshot,
  investigateAll,
  linearIssueBody,
  loadSnapshotFromFixture,
  ROOT_CAUSES,
  SHIPPING_REPOS,
  shippingDemand,
} from '../../factory/empty-queue-investigator.mjs';

const fixtureDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../factory/fixtures/empty-queue'
);

function load(name) {
  return loadSnapshotFromFixture(join(fixtureDir, name));
}

function github(
  snapshot,
  { truncated = false, oid = undefined, runs = [] } = {}
) {
  return async args => {
    const query = args.find(arg => arg.startsWith('query='));
    const ok = data => ({
      code: 0,
      stdout: JSON.stringify(data),
      stderr: '',
      deferred: false,
    });
    if (!query) {
      if (args[1].includes('/actions/workflows/'))
        return ok({ workflow_runs: runs });
      return ok({ value: snapshot.queueFreeze });
    }
    expect(query.match(/{/g)).toHaveLength(query.match(/}/g).length);
    if (query.includes('mergeQueue(')) {
      return ok({
        data: {
          repository: {
            mergeQueue:
              snapshot.queueDepth == null
                ? null
                : { entries: { totalCount: snapshot.queueDepth } },
          },
        },
      });
    }
    expect(query).toMatch(
      /commits\(last:1\).*commit\{oid statusCheckRollup\{contexts/
    );
    expect(query).toContain('... on CheckRun{status conclusion}');
    expect(query).toContain('... on StatusContext{state}');
    const nodes = snapshot.openPrs.map(
      ({ statusCheckRollup, reviews, comments, ...pr }) => ({
        ...pr,
        reviews: { nodes: reviews },
        comments: { nodes: comments },
        commits: {
          nodes: [
            {
              commit: {
                oid: oid ?? pr.headRefOid,
                statusCheckRollup: {
                  contexts: {
                    nodes: statusCheckRollup,
                    pageInfo: { hasNextPage: truncated },
                  },
                },
              },
            },
          ],
        },
      })
    );
    return ok({
      data: {
        repository: {
          pullRequests: { nodes, pageInfo: { hasNextPage: false } },
        },
      },
    });
  };
}

describe('empty-queue-investigator classification', () => {
  it('covers every root-cause bucket on a shipping repo', () => {
    const cases = [
      ['review-metadata-hold.json', 'review-metadata-hold'],
      ['parked-green-draft.json', 'parked-green-draft'],
      ['queue-freeze-or-hold.json', 'queue-freeze-or-hold'],
      ['dirty-or-conflict.json', 'dirty-or-conflict'],
      ['zero-ready-supply.json', 'zero-ready-supply'],
      ['runner-or-ci-degraded.json', 'runner-or-ci-degraded'],
      ['ready-not-enrolled.json', 'ready-not-enrolled'],
    ];
    for (const [file, rootCause] of cases) {
      const report = classifyEmptyQueue(load(file));
      expect(report, file).not.toBeNull();
      expect(report.rootCause, file).toBe(rootCause);
      expect(report.topUnblockAction, file).toMatch(/\S/);
      expect(report.prs?.[0]?.headSha, file).toMatch(/^[0-9a-f]{40}$/);
    }
    expect(ROOT_CAUSES).toEqual(cases.map(([, cause]) => cause));
  });

  it.each(['review-metadata-hold', 'parked-green-draft', 'ready-not-enrolled'])(
    'maps live checks into %s',
    async cause => {
      const snapshot = load(`${cause}.json`);
      if (snapshot.openPrs[0].isDraft)
        snapshot.openPrs[0].mergeStateStatus = 'DRAFT';
      if (cause === 'review-metadata-hold')
        snapshot.openPrs[0].mergeStateStatus = 'BLOCKED';
      const fetched = await fetchRepoSnapshot(snapshot.repo, {
        runGh: github(snapshot),
      });
      expect(classifyEmptyQueue(fetched)?.rootCause).toBe(cause);
    }
  );

  it('never treats missing queues or stale and incomplete rollups as confirmed', async () => {
    const base = load('review-metadata-hold.json');
    for (const queueDepth of [null, undefined]) {
      expect(classifyEmptyQueue({ ...base, queueDepth })).toBeNull();
      expect(
        classifyEmptyQueue(
          await fetchRepoSnapshot(base.repo, {
            runGh: github({ ...base, queueDepth }),
          })
        )
      ).toBeNull();
    }
    for (const shape of [{ truncated: true }, { oid: 'b'.repeat(40) }]) {
      const fetched = await fetchRepoSnapshot(base.repo, {
        runGh: github(base, shape),
      });
      expect(classifyEmptyQueue(fetched).evidence.reviewHolds).toEqual([]);
    }
  });

  it('identifies outages even when no check has settled and respects explicit holds', () => {
    const blocked = load('zero-ready-supply.json');
    expect(
      classifyEmptyQueue({ ...blocked, runnerHealth: { queuedRuns: 201 } })
        .rootCause
    ).toBe('runner-or-ci-degraded');
    const frozen = load('queue-freeze-or-hold.json');
    expect(classifyEmptyQueue(frozen).topUnblockAction).toContain(
      'freeze owner'
    );
    expect(
      classifyEmptyQueue({ ...frozen, queueFreeze: '0' }).topUnblockAction
    ).toContain('lane-fix-red');
    expect(
      classifyEmptyQueue(load('parked-green-draft.json')).topUnblockAction
    ).toContain('PR owner');
  });

  it('uses recent decided workflow runs to identify an outage before PRs turn green', async () => {
    const blocked = load('zero-ready-supply.json');
    const runs = ['failure', 'startup_failure', 'success', 'cancelled'].map(
      conclusion => ({ status: 'completed', conclusion })
    );
    const fetched = await fetchRepoSnapshot(blocked.repo, {
      runGh: github(blocked, { runs }),
    });
    expect(fetched.runnerHealth.recentCiFailureRate).toBeCloseTo(2 / 3);
    expect(classifyEmptyQueue(fetched).rootCause).toBe('runner-or-ci-degraded');
  });

  it('produces one pair per repo and confines the doctor backlog to Jovie', async () => {
    const runGh = github({ queueDepth: 0, openPrs: [] });
    const result = await investigateAll({
      runGh,
      backlogCount: 3,
      repos: [...SHIPPING_REPOS, SHIPPING_REPOS[0]],
    });
    expect(result.errors).toEqual([]);
    expect(Object.keys(result.failures)).toEqual(['JovieInc/Jovie']);
    const row = result.failures['JovieInc/Jovie'];
    expect(row.event.detail).toContain('3 qualified backlog');
    expect(row.investigation).toContain('3 qualified backlog');
  });

  it('leaves an eligible freeze to the installed Green Enroll guard only', async () => {
    const snapshot = { ...load('ready-not-enrolled.json'), queueFreeze: '1' };
    const options = { repos: ['JovieInc/Jovie'], runGh: github(snapshot) };
    const guards = {
      QUEUE_FREEZE_STALL_FINGERPRINT: 'freeze',
      buildEnqueueGuardEvents: () => [{ fingerprint: 'freeze' }],
    };
    expect(
      (await investigateAll({ ...options, guards: null })).failures[
        'JovieInc/Jovie'
      ].event.detail
    ).toContain('QUEUE_FREEZE');
    expect(await investigateAll({ ...options, guards })).toEqual({
      failures: {},
      errors: [],
    });
  });

  it('classifies empty queue on all four Jovie shipping repos', () => {
    const byRepo = {
      'JovieInc/Jovie': 'review-metadata-hold.json',
      'JovieInc/summer-config': 'parked-green-draft.json',
      'JovieInc/ci': 'queue-freeze-or-hold.json',
      'JovieInc/LogYourBody': 'dirty-or-conflict.json',
    };
    for (const repo of SHIPPING_REPOS) {
      const snapshot = JSON.parse(
        readFileSync(
          join(fixtureDir, byRepo[repo] ?? 'review-metadata-hold.json'),
          'utf8'
        )
      );
      snapshot.repo = repo;
      const report = classifyEmptyQueue(snapshot);
      expect(report?.repo).toBe(repo);
      expect(report?.queueDepth).toBe(0);
    }
  });

  it('does not investigate a nonempty queue or zero demand', () => {
    const base = load('review-metadata-hold.json');
    expect(classifyEmptyQueue({ ...base, queueDepth: 2 })).toBeNull();
    expect(
      classifyEmptyQueue({
        ...base,
        queueDepth: 0,
        openPrs: [],
      })
    ).toBeNull();
    expect(shippingDemand({ openPrs: [] })).toBe(false);
    expect(
      shippingDemand({
        openPrs: [{ isDraft: true, body: '<!-- jovie-auto-ready: park -->' }],
      })
    ).toBe(true);
  });

  it('builds factory-failure and Linear bodies with PR numbers and SHAs', () => {
    const report = classifyEmptyQueue(load('dirty-or-conflict.json'));
    const event = buildFailureEvent(report, {
      runUrl: 'https://example.test/run',
    });
    expect(event.fingerprint).toBe(
      'empty-queue-investigator:JovieInc/LogYourBody'
    );
    expect(event.detail).toContain('#77@d000000');
    const linear = linearIssueBody(report, {
      runUrl: 'https://example.test/run',
    });
    expect(linear).toContain('`d000000000000000000000000000000000000004`');
    expect(linear).toContain('Always Be Shipping');
  });
});

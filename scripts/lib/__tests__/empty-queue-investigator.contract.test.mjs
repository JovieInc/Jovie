import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildFailureEvent,
  classifyEmptyQueue,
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

describe('empty-queue-investigator classification', () => {
  it('covers every root-cause bucket on a shipping repo', () => {
    const cases = [
      ['review-metadata-hold.json', 'review-metadata-hold'],
      ['parked-green-draft.json', 'parked-green-draft'],
      ['queue-freeze-or-hold.json', 'queue-freeze-or-hold'],
      ['dirty-or-conflict.json', 'dirty-or-conflict'],
      ['zero-ready-supply.json', 'zero-ready-supply'],
      ['runner-or-ci-degraded.json', 'runner-or-ci-degraded'],
    ];
    for (const [file, rootCause] of cases) {
      const report = classifyEmptyQueue(load(file));
      expect(report, file).not.toBeNull();
      expect(report.rootCause, file).toBe(rootCause);
      expect(report.topUnblockAction, file).toMatch(/\S/);
      expect(report.prs?.[0]?.headSha, file).toMatch(/^[0-9a-f]{40}$/);
    }
    expect(ROOT_CAUSES).toHaveLength(6);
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
      'empty-queue-investigator:JovieInc/LogYourBody:dirty-or-conflict'
    );
    expect(event.detail).toContain('#77@d000000');
    const linear = linearIssueBody(report, {
      runUrl: 'https://example.test/run',
    });
    expect(linear).toContain('`d000000000000000000000000000000000000004`');
    expect(linear).toContain('Always Be Shipping');
  });
});

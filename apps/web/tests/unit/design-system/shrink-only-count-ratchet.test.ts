import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  evaluateShrinkOnlyCount,
  resolveShrinkOnlyCountEvent,
  SHRINK_ONLY_COUNT_EVENTS,
  SHRINK_ONLY_COUNT_STATUSES,
} from '@/lib/design/shrink-only-count-ratchet';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LINEAR_RATCHET_PATH = join(__dirname, 'linear-namespace-ratchet.test.ts');

describe('shrink-only count ratchet (merge-group safe)', () => {
  it('passes when count matches the baseline', () => {
    expect(
      evaluateShrinkOnlyCount({
        count: 1609,
        baseline: 1609,
        event: SHRINK_ONLY_COUNT_EVENTS.MERGE_GROUP,
        metric: '--linear-* usage',
      })
    ).toMatchObject({
      ok: true,
      status: SHRINK_ONLY_COUNT_STATUSES.PASS,
      message: '',
    });
  });

  it('fails closed on growth in every event, including merge_group', () => {
    for (const event of Object.values(SHRINK_ONLY_COUNT_EVENTS)) {
      const verdict = evaluateShrinkOnlyCount({
        count: 2239,
        baseline: 2237,
        event,
        metric: 'arbitrary Tailwind values',
      });
      expect(verdict).toMatchObject({
        ok: false,
        status: SHRINK_ONLY_COUNT_STATUSES.REGRESSION,
        event,
      });
      expect(verdict.message).toContain('2239 > baseline 2237');
    }
  });

  it('does not fail a merge_group for shrink-without-baseline (1609→1607)', () => {
    const verdict = evaluateShrinkOnlyCount({
      count: 1607,
      baseline: 1609,
      event: SHRINK_ONLY_COUNT_EVENTS.MERGE_GROUP,
      metric: '--linear-* usage',
    });

    expect(verdict).toMatchObject({
      ok: true,
      status: SHRINK_ONLY_COUNT_STATUSES.SIBLING_SHRINK,
      count: 1607,
      baseline: 1609,
    });
    expect(verdict.message).toContain('UNMERGEABLE');
    expect(verdict.message).toContain('1607');
  });

  it('passes an inherited stale floor on pull_request and local (JOV-5326)', () => {
    // merge_group's sibling-shrink leniency let a removal land without the
    // floor update, so the merge-base already measures 1607 < baseline 1609.
    for (const event of [
      SHRINK_ONLY_COUNT_EVENTS.PULL_REQUEST,
      SHRINK_ONLY_COUNT_EVENTS.LOCAL,
    ] as const) {
      const verdict = evaluateShrinkOnlyCount({
        count: 1607,
        baseline: 1609,
        baseCount: 1607,
        event,
        metric: '--linear-* usage',
      });
      expect(verdict).toMatchObject({
        ok: true,
        status: SHRINK_ONLY_COUNT_STATUSES.INHERITED_SHRINK,
        event,
      });
      expect(verdict.message).toContain('inherited');
      expect(verdict.message).toContain('1607');
    }
  });

  it('passes with a notice when this tree authored the below-baseline shrink (JOV-5326)', () => {
    // The base was at the floor and this tree removed occurrences without
    // lowering the baseline — an improvement passes with a notice.
    for (const event of [
      SHRINK_ONLY_COUNT_EVENTS.PULL_REQUEST,
      SHRINK_ONLY_COUNT_EVENTS.LOCAL,
    ] as const) {
      const verdict = evaluateShrinkOnlyCount({
        count: 1605,
        baseline: 1609,
        baseCount: 1607,
        event,
        metric: '--linear-* usage',
      });
      expect(verdict).toMatchObject({
        ok: true,
        status: SHRINK_ONLY_COUNT_STATUSES.UNBASELINED_SHRINK,
        event,
      });
      expect(verdict.message).toContain('lower the baseline to 1605');
    }
  });

  it('keeps the CI notice off stdout, where callers print JSON', () => {
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    evaluateShrinkOnlyCount({ count: 10, baseline: 11, event: 'local' });
    expect(log).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('passes unbaselined shrink with a notice on pull_request and local', () => {
    for (const event of [
      SHRINK_ONLY_COUNT_EVENTS.PULL_REQUEST,
      SHRINK_ONLY_COUNT_EVENTS.LOCAL,
    ] as const) {
      const verdict = evaluateShrinkOnlyCount({
        count: 1607,
        baseline: 1609,
        event,
        metric: '--linear-* usage',
      });
      expect(verdict).toMatchObject({
        ok: true,
        status: SHRINK_ONLY_COUNT_STATUSES.UNBASELINED_SHRINK,
        event,
      });
      expect(verdict.message).toContain('lower the baseline to 1607');
    }
  });

  it('keeps Actions improvement notices on stderr and JSON on stdout', () => {
    const run = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { evaluateShrinkOnlyCount } from './lib/design/shrink-only-count-ratchet.ts';
         const verdict = evaluateShrinkOnlyCount({ count: 10, baseline: 11 });
         process.stdout.write(JSON.stringify(verdict));`,
      ],
      {
        cwd: join(__dirname, '../../..'),
        encoding: 'utf8',
        env: {
          NODE_ENV: 'test',
          GITHUB_ACTIONS: 'true',
          GITHUB_EVENT_NAME: 'pull_request',
        },
      }
    );

    expect(run.status, run.stderr).toBe(0);
    const verdict = JSON.parse(run.stdout);
    expect(verdict).toMatchObject({
      ok: true,
      status: SHRINK_ONLY_COUNT_STATUSES.UNBASELINED_SHRINK,
    });
    expect(run.stderr).toContain(
      `::notice title=ratchet improved::${verdict.message}`
    );
  });

  it('reads GITHUB_EVENT_NAME so merge_group unit shards use the sibling-shrink pass', () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'merge_group');
    try {
      expect(
        evaluateShrinkOnlyCount({
          count: 1607,
          baseline: 1609,
          metric: '--linear-* usage',
        })
      ).toMatchObject({
        ok: true,
        status: SHRINK_ONLY_COUNT_STATUSES.SIBLING_SHRINK,
        event: SHRINK_ONLY_COUNT_EVENTS.MERGE_GROUP,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('maps GitHub event names and treats unknown/empty as local', () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'merge_group');
    try {
      expect(resolveShrinkOnlyCountEvent('merge_group')).toBe(
        SHRINK_ONLY_COUNT_EVENTS.MERGE_GROUP
      );
      expect(resolveShrinkOnlyCountEvent('pull_request')).toBe(
        SHRINK_ONLY_COUNT_EVENTS.PULL_REQUEST
      );
      expect(resolveShrinkOnlyCountEvent('workflow_dispatch')).toBe(
        SHRINK_ONLY_COUNT_EVENTS.LOCAL
      );
      expect(resolveShrinkOnlyCountEvent('')).toBe(
        SHRINK_ONLY_COUNT_EVENTS.LOCAL
      );
      expect(resolveShrinkOnlyCountEvent(undefined)).toBe(
        SHRINK_ONLY_COUNT_EVENTS.LOCAL
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rejects non-finite measurements', () => {
    expect(() =>
      evaluateShrinkOnlyCount({ count: Number.NaN, baseline: 1 })
    ).toThrow(/finite numbers/);
    expect(() =>
      evaluateShrinkOnlyCount({ count: 1, baseline: Number.POSITIVE_INFINITY })
    ).toThrow(/finite numbers/);
    expect(() =>
      evaluateShrinkOnlyCount({
        count: 1,
        baseline: 2,
        baseCount: Number.NaN,
      })
    ).toThrow(/finite numbers/);
  });

  it('keeps linear-namespace ratchet on the merge_group-safe helper', () => {
    const source = readFileSync(LINEAR_RATCHET_PATH, 'utf8');
    expect(source).toContain('evaluateShrinkOnlyCount');
    expect(source).not.toMatch(
      /if\s*\(\s*count\s*<\s*baseline\.count\s*\)\s*\{\s*expect\.fail/
    );
  });
});

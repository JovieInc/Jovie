import { describe, expect, it } from 'vitest';
import {
  CHECK_WINDOW_LIMIT,
  isProdGoldenPathCheckWindows,
  nextCheckWindows,
  surfaceCheckWindows,
} from './prod-golden-path-check-runs';
import type { ProdGoldenPathReceipt } from './prod-golden-path-ledger';

const SHA = 'a'.repeat(40);
const SHA2 = 'b'.repeat(40);

function at(minute: number, ms = 0): string {
  return new Date(Date.UTC(2026, 11, 1, 0, minute) + ms).toISOString();
}

function receipt(
  minute: number,
  overrides: Partial<ProdGoldenPathReceipt> = {}
): ProdGoldenPathReceipt {
  return {
    schema: 'jovie.prod-golden-path-receipt/v1',
    surface: 'chat',
    status: 'passed',
    sha: SHA,
    deploymentId: null,
    startedAt: at(minute),
    endedAt: at(minute, 3_000),
    runUrl: null,
    screenIds: [],
    identity: 'creator-ready',
    checks: [
      {
        id: 'first-reply',
        status: 'passed',
        startedAt: at(minute),
        endedAt: at(minute, 1_200),
        summary: '',
      },
      {
        id: 'composer-ready',
        status: 'skipped',
        startedAt: at(minute),
        endedAt: at(minute),
        summary: '',
      },
    ],
    blocker: null,
    issueUrl: null,
    observations: [],
    ...overrides,
  };
}

describe('prod golden-path check runs', () => {
  it('records exercised checks with their duration and skips skipped ones', () => {
    const windows = nextCheckWindows(undefined, receipt(0));
    expect(windows).toEqual({
      'first-reply': [
        {
          sha: SHA,
          status: 'passed',
          endedAt: at(0, 1_200),
          durationMs: 1_200,
        },
      ],
    });
  });

  it('never counts a carried copy of the same walk twice', () => {
    const walked = receipt(0);
    const carried = receipt(5, {
      sha: SHA2,
      checks: [
        {
          id: 'carried-forward',
          status: 'passed',
          startedAt: at(5),
          endedAt: at(5),
          summary: 'carried',
        },
        ...walked.checks,
      ],
      carriedFrom: { sha: SHA, endedAt: walked.endedAt, runUrl: null },
    } as Partial<ProdGoldenPathReceipt>);
    const windows = nextCheckWindows(
      nextCheckWindows(undefined, walked),
      carried
    );
    expect(windows['first-reply']).toHaveLength(1);
    expect(windows['carried-forward']).toBeUndefined();
  });

  it('keeps out-of-order parallel walks sorted and bounded', () => {
    let windows = nextCheckWindows(undefined, receipt(30));
    for (let i = 0; i < CHECK_WINDOW_LIMIT + 4; i++) {
      windows = nextCheckWindows(windows, receipt(i));
    }
    const runs = windows['first-reply'];
    expect(runs).toHaveLength(CHECK_WINDOW_LIMIT);
    expect(runs.at(-1)?.endedAt).toBe(at(30, 1_200));
    expect(runs.map(r => r.endedAt)).toEqual(
      [...runs.map(r => r.endedAt)].sort()
    );
    expect(isProdGoldenPathCheckWindows(windows)).toBe(true);
  });

  it('seeds one run per check for records written before JOV-17789', () => {
    const latest = receipt(0);
    expect(surfaceCheckWindows({ latest })['first-reply']).toHaveLength(1);
  });

  it('rejects malformed windows', () => {
    expect(isProdGoldenPathCheckWindows([])).toBe(false);
    expect(
      isProdGoldenPathCheckWindows({ x: [{ sha: SHA, status: 'ok' }] })
    ).toBe(false);
  });
});

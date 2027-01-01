import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectRedFlags,
  FOUNDER_QUEUE_PATH,
  founderTextBody,
  handleRedFlags,
} from '../factory-projection-red-flag.mjs';
import { RED_FLAG_THRESHOLD } from '../factory-ratchet-forecast.mjs';

const now = Date.parse('2026-12-31T06:00:00.000Z');

function deadlineFlag(extra = {}) {
  return {
    id: 'jan-17-checkpoint',
    kind: 'deadline-cross',
    owner: null,
    slaMinutes: 120,
    oldProjected: '2027-01-17',
    newProjected: '2027-02-10T00:00:00.000Z',
    ...extra,
  };
}

describe('projection red flags', () => {
  it('records the z-score threshold used against the 7-day baseline', () => {
    expect(RED_FLAG_THRESHOLD.method).toBe('z-score');
    expect(RED_FLAG_THRESHOLD.z).toBe(3);
    expect(RED_FLAG_THRESHOLD.baselineDays).toBe(7);
  });

  it('flags a sudden metric break and a projection past its deadline', () => {
    const flags = detectRedFlags(
      {
        redFlagThreshold: RED_FLAG_THRESHOLD,
        entries: [
          {
            id: 'mq-failure-rate',
            kind: 'named-metric',
            direction: 'lower',
            owner: 'shipping SLO',
            slaMinutes: 2160,
            current: 0.4,
            forecast: {
              verdict: 'miss',
              projected: 0.5,
              targetDate: '2027-02-01',
            },
          },
        ],
        initiatives: [
          {
            id: 'jan-17-checkpoint',
            kind: 'checkpoint',
            dueDate: '2026-12-01',
            projectedCompletion: '2027-02-10T00:00:00.000Z',
            verdict: 'miss',
          },
        ],
      },
      { samples: { 'mq-failure-rate': { prior: 0.1 } } },
      now
    );
    expect(flags.map(flag => flag.kind)).toEqual(
      expect.arrayContaining(['metric-break', 'deadline-cross'])
    );
  });

  it('queues an SMS when a projection crosses its deadline with no owner', async () => {
    const queue = [];
    const repoRoot = mkdtempSync(join(tmpdir(), 'founder-alert-'));
    const result = await handleRedFlags([deadlineFlag()], {
      nowMs: now,
      queue,
      repoRoot,
      remediate: async () => ({ ok: false }),
    });
    expect(result.handled[0].sms).toBe('queued');
    expect(queue).toHaveLength(1);
    expect(readFileSync(join(repoRoot, FOUNDER_QUEUE_PATH), 'utf8')).toContain(
      'projection-jan-17-checkpoint'
    );
    expect(queue[0].path).toBe('/ovie/v1/customer-voice/alerts');
    expect(queue[0].state).toBe('queued');
    const body = founderTextBody(deadlineFlag());
    expect(body).toContain('jan-17-checkpoint slipped');
    expect(body).toContain('Old: 2027-01-17');
    expect(body).toContain('New: 2027-02-10T00:00:00.000Z');
    expect(body).toContain('cut scope');
    expect(body).toContain('make the process faster');
    expect(body).toContain('add resources');
  });

  it('sends no SMS when the deadline cross has an active fix', async () => {
    const queue = [];
    const result = await handleRedFlags(
      [
        deadlineFlag({
          owner: 'jovie-ci',
          fixInProgress: true,
          heartbeatAt: '2026-12-31T05:30:00.000Z',
        }),
      ],
      {
        nowMs: now,
        queue,
        remediate: async () => ({ ok: true }),
      }
    );
    expect(result.handled[0].sms).toBe('suppressed');
    expect(result.handled[0].reason).toBe('active_fix');
    expect(queue).toHaveLength(0);
  });

  it('keeps active-fix heartbeat metadata on detected flags', () => {
    const flags = detectRedFlags(
      {
        redFlagThreshold: RED_FLAG_THRESHOLD,
        entries: [],
        initiatives: [
          {
            id: 'jan-17-checkpoint',
            kind: 'checkpoint',
            owner: 'jovie-ci',
            slaMinutes: 120,
            dueDate: '2026-12-01',
            projectedCompletion: '2027-02-10T00:00:00.000Z',
            verdict: 'miss',
            fixInProgress: true,
            heartbeatAt: '2026-12-31T05:30:00.000Z',
          },
        ],
      },
      { samples: {} },
      now
    );
    expect(flags[0].fixInProgress).toBe(true);
    expect(flags[0].heartbeatAt).toBe('2026-12-31T05:30:00.000Z');
  });
});

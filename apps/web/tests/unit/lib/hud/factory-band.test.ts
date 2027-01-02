import { beforeEach, describe, expect, it, vi } from 'vitest';

const { captureError, getAdminCapacity } = vi.hoisted(() => ({
  captureError: vi.fn(async () => undefined),
  getAdminCapacity: vi.fn(),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError }));
vi.mock('@/lib/admin/capacity', () => ({ getAdminCapacity }));
vi.mock('@/lib/redis', () => ({ getRedis: () => null }));

import {
  CAPTAIN_SNAPSHOT_SCHEMA,
  readCaptainSnapshot,
} from '@/lib/hud/factory-band/captain-snapshot';
import {
  CAPTAIN_READING_MAX_AGE_MS,
  factoryPulse,
  viewCaptains,
} from '@/lib/hud/factory-band/contract';
import {
  type FactoryLinearDeps,
  getFactoryLinear,
  getFactoryReadings,
  resetFactoryLinearForTests,
} from '@/lib/hud/factory-band/readings.server';
import {
  factoryCaptains,
  minutesBefore,
  FACTORY_NOW as NOW,
} from '@/tests/fixtures/hud-factory-band';

type Json = Record<string, unknown>;

function snapshot(overrides: Json = {}, captain: Json = {}): string {
  const body = {
    schema: CAPTAIN_SNAPSHOT_SCHEMA,
    writer: 'capy-automation',
    readAt: minutesBefore(10),
    captains: [
      {
        name: 'Harbor',
        thread: 'DEMO-101',
        status: 'working',
        model: 'example/model-large',
        lastTurnAt: minutesBefore(14),
        item: 'Sample item',
        blocker: null,
        ...captain,
      },
    ],
    ...overrides,
  };
  return `Captain snapshot\n\n\`\`\`json\n${JSON.stringify(body, null, 2)}\n\`\`\`\n`;
}

describe('readCaptainSnapshot', () => {
  it('reads a valid snapshot and drops fields outside the schema', () => {
    const reading = readCaptainSnapshot(
      [snapshot({ note: 'x' }, { email: 'someone@example.com' })],
      NOW
    );
    expect(reading).toEqual({
      state: 'read',
      readAt: minutesBefore(10),
      writer: 'capy-automation',
      captains: [
        {
          name: 'Harbor',
          thread: 'DEMO-101',
          status: 'working',
          model: 'example/model-large',
          lastTurnAt: minutesBefore(14),
          item: 'Sample item',
          blocker: null,
        },
      ],
    });
  });

  it('is missing when no comment carries the marker', () => {
    expect(readCaptainSnapshot(['All captains fine'], NOW)).toEqual({
      state: 'missing',
      lastReadAt: null,
    });
  });

  it.each([
    ['broken JSON', snapshot().replace('"captains"', 'captains')],
    ['an unknown status', snapshot({}, { status: 'great' })],
    ['an unknown writer', snapshot({ writer: 'someone-else' })],
    ['no captains', snapshot({ captains: [] })],
    ['a time in the future', snapshot({ readAt: minutesBefore(-30) })],
    ['a time that is not a time', snapshot({ readAt: 'today' })],
  ])('is unreadable with %s, and keeps the last good time', (_, body) => {
    expect(readCaptainSnapshot([body], NOW, minutesBefore(70))).toEqual({
      state: 'unreadable',
      lastReadAt: minutesBefore(70),
    });
  });

  it('takes the newest valid snapshot whatever the comment order', () => {
    const reading = readCaptainSnapshot(
      [
        snapshot({ readAt: minutesBefore(80) }),
        snapshot({ readAt: minutesBefore(5) }),
        snapshot({ readAt: minutesBefore(40) }),
      ],
      NOW
    );
    expect(reading).toMatchObject({ state: 'read', readAt: minutesBefore(5) });
  });

  it('shortens long text to one line', () => {
    const reading = readCaptainSnapshot(
      [snapshot({}, { blocker: `first\nsecond ${'x'.repeat(400)}` })],
      NOW
    );
    const blocker =
      reading.state === 'read' ? reading.captains[0]?.blocker : null;
    expect(blocker).toMatch(/^first second x+…$/);
    expect(blocker).toHaveLength(160);
  });
});

describe('freshness and pulse', () => {
  const at = (ageMs: number) =>
    viewCaptains(
      { ...factoryCaptains, readAt: new Date(NOW - ageMs).toISOString() },
      NOW
    );

  it('is fresh up to 90 minutes and not a moment longer', () => {
    expect(at(CAPTAIN_READING_MAX_AGE_MS).fresh).toBe(true);
    expect(at(CAPTAIN_READING_MAX_AGE_MS + 1)).toMatchObject({ fresh: false });
  });

  it('never says moving without a fresh captain reading, even after a merge', () => {
    const justMerged = [minutesBefore(1)];
    const views = [
      viewCaptains(undefined, NOW),
      at(CAPTAIN_READING_MAX_AGE_MS + 1),
      ...(
        ['missing', 'unreadable', 'unavailable', 'not_configured'] as const
      ).map(state => viewCaptains({ state, lastReadAt: null }, NOW)),
    ];
    for (const view of views) {
      expect(factoryPulse(view, justMerged, NOW)).toEqual({
        state: 'no-reading',
        lastSignAt: minutesBefore(1),
      });
    }
  });

  it.each([
    [60, 'moving'],
    [61, 'slow'],
    [180, 'slow'],
    [181, 'stopped'],
  ])('with the last sign %i minutes ago is %s', (minutes, state) => {
    const quiet = viewCaptains({ ...factoryCaptains, captains: [] }, NOW);
    expect(factoryPulse(quiet, [minutesBefore(minutes)], NOW).state).toBe(
      state
    );
  });

  it('is stopped when a fresh reading holds no sign of work', () => {
    const quiet = viewCaptains({ ...factoryCaptains, captains: [] }, NOW);
    expect(factoryPulse(quiet, [], NOW)).toEqual({
      state: 'stopped',
      lastSignAt: null,
    });
  });
});

const state = (type: string) => ({ state: { type } });
const page = { hasNextPage: false };

function payload(body: string | null = snapshot()) {
  return {
    captains: { comments: { nodes: body ? [{ body }] : [] } },
    design: {
      children: {
        nodes: ['completed', 'completed', 'started', 'canceled'].map(state),
        pageInfo: page,
      },
    },
    waiting: {
      nodes: [{ identifier: 'DEMO-1', title: 'Sample question' }],
      pageInfo: page,
    },
  };
}

function setup(overrides: Partial<FactoryLinearDeps> = {}) {
  const clock = { now: NOW };
  const query = vi.fn<FactoryLinearDeps['query']>(async () => payload());
  const deps: FactoryLinearDeps = {
    configured: true,
    redis: null,
    query,
    now: () => clock.now,
    ...overrides,
  };
  return { clock, query, deps };
}

describe('factory readings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetFactoryLinearForTests();
    getAdminCapacity.mockResolvedValue({ view: { providers: [] } });
  });

  it('asks Linear once for many screens and again after two minutes', async () => {
    const { clock, query, deps } = setup();
    await Promise.all([getFactoryLinear(deps), getFactoryLinear(deps)]);
    clock.now += 119_000;
    await getFactoryLinear(deps);
    expect(query).toHaveBeenCalledTimes(1);
    clock.now += 1_000;
    await getFactoryLinear(deps);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('keeps the old record with its old time when Linear fails', async () => {
    const { clock, query, deps } = setup();
    await getFactoryLinear(deps);
    query.mockRejectedValue(new Error('down'));
    clock.now += 5 * 60_000;
    const record = await getFactoryLinear(deps);
    expect(record?.readAt).toBe(new Date(NOW).toISOString());
    expect(captureError).toHaveBeenCalledOnce();
  });

  it('uses a current record another server stored', async () => {
    const stored = {
      readAt: minutesBefore(1),
      captains: factoryCaptains,
      design: null,
      waiting: null,
    };
    const { query, deps } = setup({
      redis: {
        get: vi.fn(async () => stored),
        set: vi.fn(async () => 'OK'),
      } as unknown as FactoryLinearDeps['redis'],
    });
    expect(await getFactoryLinear(deps)).toEqual(stored);
    expect(query).not.toHaveBeenCalled();
  });

  it('remembers the last good captain time once the comment breaks', async () => {
    const { clock, query, deps } = setup();
    await getFactoryLinear(deps);
    query.mockResolvedValue(payload(snapshot({ captains: [] })));
    clock.now += 3 * 60_000;
    expect((await getFactoryLinear(deps))?.captains).toEqual({
      state: 'unreadable',
      lastReadAt: minutesBefore(10),
    });
  });

  it('counts finished design work and leaves out canceled work', async () => {
    const { deps } = setup();
    expect((await getFactoryReadings('admin', deps)).design).toEqual({
      done: 2,
      total: 3,
    });
  });

  it('gives no design count when Linear has more than one page', async () => {
    const more = payload();
    more.design.children.pageInfo = { hasNextPage: true };
    const { deps } = setup({ query: async () => more });
    expect((await getFactoryReadings('admin', deps)).design).toBeNull();
  });

  it('sends the kiosk link counts and states, never titles or messages', async () => {
    const { deps } = setup({
      query: async () =>
        payload(snapshot({}, { item: 'Private item', blocker: 'Private why' })),
    });
    const admin = await getFactoryReadings('admin', deps);
    expect(JSON.stringify(admin)).toContain('Private item');
    const kiosk = await getFactoryReadings('kiosk', deps);
    expect(kiosk.waiting).toEqual({ count: 1, more: false, titles: null });
    expect(kiosk.captains).toMatchObject({
      state: 'read',
      captains: [{ name: 'Harbor', item: null, blocker: null }],
    });
    expect(JSON.stringify(kiosk)).not.toMatch(/Private|Sample question/);
  });

  it('says so when Linear is not connected, and never asks it', async () => {
    const { query, deps } = setup({ configured: false });
    expect(await getFactoryReadings('admin', deps)).toMatchObject({
      linearReadAt: null,
      captains: { state: 'not_configured' },
      design: null,
      waiting: null,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('keeps the rest of the band when the plan read fails', async () => {
    getAdminCapacity.mockRejectedValue(new Error('no registry'));
    const { deps } = setup();
    const readings = await getFactoryReadings('admin', deps);
    expect(readings.plans).toEqual([]);
    expect(readings.design).not.toBeNull();
  });
});

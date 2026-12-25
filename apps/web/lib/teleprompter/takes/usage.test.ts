import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  limit: vi.fn(),
  where: vi.fn(),
  listTakeObjects: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (condition: unknown) => {
          mocks.where(condition);
          return { limit: mocks.limit };
        },
      }),
    }),
  },
}));
vi.mock('drizzle-orm', async importOriginal => ({
  ...(await importOriginal<typeof import('drizzle-orm')>()),
  eq: (_column: unknown, value: unknown) => ({ value }),
}));
vi.mock('./storage', () => ({ listTakeObjects: mocks.listTakeObjects }));

import { readTakeUsage, summarizeTakeUsage } from './usage';

const ROOT = 'jovie/teleprompter/takes/';
const NOW = Date.parse('2026-12-23T00:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000);
const stored = (key: string, days: number) => ({
  key: `${ROOT}${key}`,
  size: 1,
  uploadedAt: ago(days),
});

describe('take usage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.limit.mockResolvedValue([{ id: 'smoke' }]);
  });

  it('counts saved takes per owner, dated by the video', () => {
    expect(
      summarizeTakeUsage(
        [
          stored('u1/a.webm', 10),
          stored('u1/a.json', 0),
          stored('u1/b.mp4', 1),
          stored('u1/b.json', 1),
          stored('u2/c.mp4', 40),
          stored('u2/c.json', 40),
        ],
        'smoke',
        NOW
      )
    ).toEqual({
      owners: 2,
      ownersWithRepeatTakes: 1,
      takes: 3,
      takesLast7Days: 1,
      takesLast30Days: 2,
      ownersLast7Days: 1,
      ownersLast30Days: 1,
      lastTakeAt: ago(1).toISOString(),
    });
  });

  it('leaves out the smoke account and uploads that were never saved', () => {
    const usage = summarizeTakeUsage(
      [
        stored('smoke/a.webm', 0),
        stored('smoke/a.json', 0),
        stored('u1/unsaved.webm', 0),
      ],
      'smoke',
      NOW
    );
    expect(usage).toMatchObject({ owners: 0, takes: 0, lastTakeAt: null });
  });

  it('reads every page and looks the smoke account up by its exact address', async () => {
    mocks.listTakeObjects
      .mockResolvedValueOnce({
        objects: [stored('u1/a.webm', 1), stored('smoke/s.json', 1)],
        cursor: 'next',
      })
      .mockResolvedValueOnce({ objects: [stored('u1/a.json', 1)] });
    await expect(readTakeUsage()).resolves.toMatchObject({
      owners: 1,
      takes: 1,
    });
    expect(mocks.where).toHaveBeenCalledWith({
      value: 'browse-ready+clerk_test@jov.ie',
    });
    expect(mocks.listTakeObjects.mock.calls).toEqual([
      [{ prefix: ROOT }],
      [{ prefix: ROOT, cursor: 'next' }],
    ]);
  });

  it('refuses to count when the smoke account cannot be identified', async () => {
    mocks.limit.mockResolvedValue([]);
    await expect(readTakeUsage()).rejects.toMatchObject({
      code: 'take-usage-smoke-account-missing',
    });
    expect(mocks.listTakeObjects).not.toHaveBeenCalled();
  });
});

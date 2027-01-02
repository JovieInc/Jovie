import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const chain = {
    rows: [] as unknown[],
    limit: vi.fn(),
    select: vi.fn(),
    from: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
  };
  chain.select.mockImplementation(() => chain);
  chain.from.mockImplementation(() => chain);
  chain.where.mockImplementation(() => chain);
  chain.orderBy.mockImplementation(() => chain);
  chain.limit.mockImplementation(async () => chain.rows);
  return chain;
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: { select: mocks.select } }));

import { listFounderAsksWaiting } from './inbox-waiting.server';

describe('listFounderAsksWaiting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rows = [];
  });

  it('maps open founder asks to Summer items with absolute deep links', async () => {
    mocks.rows = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        source: 'linear',
        title: '  Approve the\n pricing   page copy?  ',
        deepLink: '/app/ov/inbox/00000000-0000-4000-8000-000000000001',
        createdAt: new Date('2026-12-26T17:40:00.000Z'),
      },
    ];
    const items = await listFounderAsksWaiting(
      new Date('2026-12-26T18:00:00.000Z')
    );
    expect(items).toEqual([
      {
        id: '00000000-0000-4000-8000-000000000001',
        source: 'linear',
        ask: 'Approve the pricing page copy?',
        deepLink:
          'https://jov.ie/app/ov/inbox/00000000-0000-4000-8000-000000000001',
        openedAt: '2026-12-26T17:40:00.000Z',
      },
    ]);
    expect(mocks.where).toHaveBeenCalledTimes(1);
    expect(mocks.limit).toHaveBeenCalledWith(50);
  });

  it('returns nothing when no ask has waited 15 minutes', async () => {
    await expect(
      listFounderAsksWaiting(new Date('2026-12-26T18:00:00.000Z'))
    ).resolves.toEqual([]);
  });
});

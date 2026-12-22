import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  tableExists: true,
  results: [] as unknown[][],
  calls: [] as string[],
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => {
  const builder = (): Record<string, unknown> => {
    const result = state.results.shift() ?? [];
    const chain: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown) => resolve(result),
    };
    for (const method of ['from', 'where', 'groupBy', 'orderBy', 'limit']) {
      chain[method] = (..._args: unknown[]) => {
        state.calls.push(method);
        return chain;
      };
    }
    chain.offset = (value: number) => {
      state.calls.push(`offset:${value}`);
      return chain;
    };
    return chain;
  };
  return {
    db: { select: builder },
    doesTableExist: async () => state.tableExists,
  };
});

import {
  getContactTagCounts,
  getTaggedPeople,
} from '@/lib/admin/tagged-people';

const person = {
  dedupeKey: 'handle:synthetic-angel',
  stage: 'suggested',
  displayName: 'Synthetic Angel',
  email: null,
  handle: 'synthetic-angel',
  avatarUrl: null,
  purposeTags: ['fundraising'],
  sourceTags: ['bookface'],
  segment: 'network',
  certifiedAt: null,
  stageAt: null,
  activityAt: null,
  firstSeenAt: null,
  userId: null,
  creatorProfileId: null,
  leadId: null,
  waitlistEntryId: null,
};

describe('tagged people read model (JOV-17532)', () => {
  beforeEach(() => {
    state.tableExists = true;
    state.results = [];
    state.calls = [];
  });

  it('degrades to empty when contacts is unprovisioned', async () => {
    state.tableExists = false;
    expect(await getContactTagCounts()).toEqual([]);
    const result = await getTaggedPeople({ tag: 'fundraising' });
    expect(result.people).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.metrics.total).toBe(0);
    expect(state.calls).toEqual([]);
  });

  it('returns each tag with a numeric people count', async () => {
    state.results = [[{ tag: 'fundraising', count: '3' }]];
    expect(await getContactTagCounts()).toEqual([
      { tag: 'fundraising', count: 3 },
    ]);
  });

  it('lists network people under a tag with stage metrics and paging', async () => {
    state.results = [
      [
        { stage: 'suggested', count: '2' },
        { stage: 'paying', count: 1 },
      ],
      [person],
      [{ count: '3' }],
    ];
    const result = await getTaggedPeople({
      tag: 'fundraising',
      page: 2,
      pageSize: 2,
    });
    expect(result.people).toEqual([person]);
    expect(result.total).toBe(3);
    expect(result.metrics).toMatchObject({ total: 3, suggested: 2, paying: 1 });
    expect(state.calls).toContain('offset:2');
  });
});

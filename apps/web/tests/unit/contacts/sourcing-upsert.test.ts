import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const state = vi.hoisted(() => ({
  calls: [] as {
    values: unknown[];
    conflict: { target: unknown; set: Record<string, unknown> };
  }[],
  returned: [] as { inserted: boolean }[],
}));

vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({
      values: (values: unknown[]) => ({
        onConflictDoUpdate: (conflict: {
          target: unknown;
          set: Record<string, unknown>;
        }) => ({
          returning: async () => {
            state.calls.push({ values, conflict });
            return state.returned;
          },
        }),
      }),
    }),
  },
}));

import { upsertSourcedPeople } from '@/lib/contacts/sourcing.server';
import { contacts } from '@/lib/db/schema/contacts';

const tags = { purposeTags: ['fundraising'], sourceTags: ['agent:test'] };

beforeEach(() => {
  state.calls = [];
  state.returned = [];
});

describe('upsertSourcedPeople (JOV-17532)', () => {
  it('writes each deduped person once in one idempotent upsert keyed by dedupe key', async () => {
    state.returned = [{ inserted: true }, { inserted: false }];
    const result = await upsertSourcedPeople([
      { email: 'Ada@Example.com', displayName: 'Ada Example', ...tags },
      { email: 'ada@example.com', ...tags, purposeTags: ['launch'] },
      { handle: '@quill', ...tags, purposeTags: ['customer'] },
      { displayName: 'Nobody', ...tags },
    ]);
    expect(result).toEqual({
      created: 1,
      updated: 1,
      rejected: [{ index: 3, reason: 'missing_identity' }],
    });
    expect(state.calls).toHaveLength(1);
    const [call] = state.calls;
    expect(call.conflict.target).toBe(contacts.dedupeKey);
    expect(Object.keys(call.conflict.set).sort()).toEqual([
      'displayName',
      'emailNormalized',
      'lastActivityAt',
      'primaryHandle',
      'purposeTags',
      'segment',
      'sourceTags',
      'updatedAt',
    ]);
    expect(call.values).toEqual([
      expect.objectContaining({
        dedupeKey: 'email:ada@example.com',
        displayName: 'Ada Example',
        purposeTags: ['fundraising', 'launch'],
        sourceTags: ['agent:test'],
        segment: 'network',
      }),
      expect.objectContaining({
        dedupeKey: 'handle:quill',
        primaryHandle: 'quill',
        purposeTags: ['customer'],
        segment: 'customer',
      }),
    ]);
  });

  it('skips the database when nothing is valid and caps batch size', async () => {
    await expect(
      upsertSourcedPeople([{ displayName: 'Nobody', ...tags }])
    ).resolves.toEqual({
      created: 0,
      updated: 0,
      rejected: [{ index: 0, reason: 'missing_identity' }],
    });
    await expect(
      upsertSourcedPeople(
        Array.from({ length: 501 }, (_, i) => ({
          email: `p${i}@example.com`,
          ...tags,
        }))
      )
    ).rejects.toThrow(RangeError);
    expect(state.calls).toHaveLength(0);
  });
});

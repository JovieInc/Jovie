import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbOrTransaction } from '@/lib/db';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { ONBOARDING_FIRST_ACTION_MESSAGE_ID } from '@/lib/onboarding/first-value';
import { buildWelcomeMessage } from '@/lib/services/onboarding/welcome-message';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  state: vi.fn(),
  ready: vi.fn(),
}));
vi.mock('@/lib/db/onboarding-first-action-ready', () => ({
  recordOnboardingFirstActionReady: mocks.ready,
}));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: mocks.access,
}));
vi.mock('@/lib/onboarding/claimed-state', () => ({
  deriveClaimedOnboardingStateFromMessageRows: mocks.state,
}));

import { ensureOnboardingFirstAction } from './onboarding-first-action';

const input = {
  userId: '11111111-1111-4111-8111-111111111111',
  profileId: '22222222-2222-4222-8222-222222222222',
  displayName: 'Artist',
  onboardingSessionId: 'current-session',
  initialReply: '',
};

function transaction(
  results: unknown[][],
  canAdopt = true,
  canInsertHandoff = true
) {
  const selections = [...results];
  const writes: Array<{ table: unknown; value: Record<string, unknown> }> = [];
  const conditions: unknown[] = [];
  const ordering: unknown[][] = [];
  const conflict = vi.fn(() => ({
    returning: vi
      .fn()
      .mockResolvedValue(canInsertHandoff ? [{ id: 'handoff' }] : []),
  }));
  const updates: Array<{ table: unknown; value: Record<string, unknown> }> = [];
  const update = vi.fn(table => ({
    set: vi.fn(value => {
      updates.push({ table, value });
      return {
        where: vi.fn(() => ({
          returning: vi
            .fn()
            .mockResolvedValue(canAdopt ? [{ id: 'orphan' }] : []),
          then: (resolve: (value: unknown) => unknown) => resolve(undefined),
        })),
      };
    }),
  }));
  const tx = {
    execute: vi.fn().mockResolvedValue(undefined),
    update,
    select: vi.fn(() => {
      const rows = selections.shift() ?? [];
      const chain = {
        from: vi.fn(() => chain),
        innerJoin: vi.fn(() => chain),
        where: vi.fn(condition => {
          conditions.push(condition);
          return chain;
        }),
        orderBy: vi.fn((...order) => {
          ordering.push(order);
          return chain;
        }),
        limit: vi.fn().mockResolvedValue(rows),
      };
      return chain;
    }),
    insert: vi.fn(table => ({
      values: vi.fn(value => {
        writes.push({ table, value });
        return {
          onConflictDoNothing: conflict,
          returning: vi.fn().mockResolvedValue([{ id: 'new-chat' }]),
        };
      }),
    })),
  };
  return {
    tx: tx as unknown as DbOrTransaction,
    writes,
    conditions,
    ordering,
    conflict,
    update,
    updates,
    execute: tx.execute,
    select: tx.select,
  };
}
const sqlOf = (condition: unknown) =>
  new PgDialect().sqlToQuery(
    condition as Parameters<PgDialect['sqlToQuery']>[0]
  );

describe('ensureOnboardingFirstAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.ready.mockResolvedValue(undefined);
    mocks.access.mockResolvedValue({
      ok: true,
      profileId: input.profileId,
      ownerUserId: input.userId,
    });
    mocks.state.mockReturnValue({
      profileDraft: {
        activeRole: 'artist',
        outcome: 'Bring people to my single',
      },
    });
  });

  it('appends one source-aware continuation to the claimed transcript', async () => {
    const fake = transaction([
      [],
      [{ id: 'claimed-chat', creatorProfileId: input.profileId }],
      [{ toolCalls: 'new' }, { toolCalls: 'old' }],
      [{ id: 'real-release', title: 'New Light' }],
    ]);
    const result = await ensureOnboardingFirstAction(fake.tx, input);
    expect(result).toMatchObject({
      conversationId: 'claimed-chat',
      reused: true,
    });
    expect(mocks.state).toHaveBeenCalledWith([
      { toolCalls: 'old' },
      { toolCalls: 'new' },
    ]);
    expect(fake.writes).toEqual([
      {
        table: chatMessages,
        value: expect.objectContaining({
          conversationId: 'claimed-chat',
          role: 'assistant',
          clientMessageId: ONBOARDING_FIRST_ACTION_MESSAGE_ID,
          content: expect.stringContaining(
            '[Draft a promotion](/app/library?promotion=real-release)'
          ),
        }),
      },
    ]);
    expect(fake.writes[0].value.content).toContain('Bring people to my single');
    expect(fake.conflict).toHaveBeenCalledOnce();
    expect(mocks.ready).toHaveBeenCalledWith(fake.tx, {
      userId: input.userId,
      profileId: input.profileId,
    });
    expect(fake.execute).toHaveBeenCalledOnce();
    expect(sqlOf(fake.conditions[3]).params).toEqual([
      input.profileId,
      'draft',
      'ingested',
    ]);
    expect(sqlOf(fake.conditions[3]).sql).toContain('"deleted_at" is null');
  });

  it('does not silently choose the latest release when the source is ambiguous', async () => {
    const fake = transaction([
      [],
      [{ id: 'saved-chat', creatorProfileId: input.profileId }],
      [],
      [
        { id: 'newer', title: 'Latest' },
        { id: 'older', title: 'Earlier' },
      ],
    ]);
    await ensureOnboardingFirstAction(fake.tx, input);
    expect(fake.writes[0].value.content).toContain(
      '[Choose a release to promote](/app/library?preset=releases)'
    );
    expect(fake.writes[0].value.content).not.toContain('?promotion=');
  });

  it('anchors retries to the handed-off chat without another message or changed transcript', async () => {
    const content = buildWelcomeMessage({
      displayName: input.displayName,
      outcome: 'Bring people to my single',
      release: null,
    });
    const fake = transaction([
      [{ id: 'original-chat', messageId: 'handoff-message', content }],
      [],
      [],
    ]);
    expect(await ensureOnboardingFirstAction(fake.tx, input)).toMatchObject({
      conversationId: 'original-chat',
      reused: true,
    });
    expect(fake.writes).toEqual([]);
    expect(fake.select).toHaveBeenCalledTimes(3);
    expect(fake.update).not.toHaveBeenCalled();
    expect(mocks.ready).not.toHaveBeenCalled();
    const guard = sqlOf(fake.conditions[0]);
    expect(guard.params).toEqual(
      expect.arrayContaining([
        input.userId,
        input.profileId,
        ONBOARDING_FIRST_ACTION_MESSAGE_ID,
        'assistant',
        'OV | %',
      ])
    );
  });

  it('adopts only a same-actor orphan, then appends the missing continuation', async () => {
    const fake = transaction([
      [],
      [{ id: 'orphan', creatorProfileId: null }],
      [],
      [],
    ]);
    await ensureOnboardingFirstAction(fake.tx, input);
    expect(fake.update).toHaveBeenCalledTimes(2);
    expect(fake.writes[0].value.content).toContain(
      '[Open your work](/app/library)'
    );
    const guard = sqlOf(fake.conditions[1]);
    expect(guard.params).toEqual(
      expect.arrayContaining([
        input.userId,
        input.profileId,
        input.onboardingSessionId,
        'OV | %',
      ])
    );
    expect(guard.sql).toContain('"creator_profile_id" is null');
    const priority = sqlOf(fake.ordering[0][0]);
    expect(priority.sql).toContain('claimedConversationId');
    expect(priority.params).toEqual([
      input.profileId,
      input.onboardingSessionId,
    ]);
  });

  it.each(['manager', 'author'])(
    'does not offer an owner-only release action for %s',
    async kind => {
      if (kind === 'manager')
        mocks.access.mockResolvedValue({
          ok: true,
          ownerUserId: 'another-owner',
        });
      else
        mocks.state.mockReturnValue({
          profileDraft: { activeRole: 'author', outcome: 'Finish my essays' },
        });
      const fake = transaction([
        [],
        [{ id: 'saved-chat', creatorProfileId: input.profileId }],
        [],
      ]);
      await ensureOnboardingFirstAction(fake.tx, input);
      expect(fake.select).toHaveBeenCalledTimes(3);
      expect(fake.writes[0].value.content).toContain(
        '[Open your work](/app/library)'
      );
      expect(fake.writes[0].value.content).not.toContain('?promotion=');
    }
  );

  it('can resume the durable claim after the signed cookie has been cleared', async () => {
    const fake = transaction([
      [],
      [{ id: 'claimed-chat', creatorProfileId: null }],
      [],
      [],
    ]);
    await ensureOnboardingFirstAction(fake.tx, {
      ...input,
      onboardingSessionId: null,
    });
    const guard = sqlOf(fake.conditions[1]);
    expect(guard.sql).toContain('claimedConversationId');
    expect(guard.params).toEqual(
      expect.arrayContaining([
        input.userId,
        input.profileId,
        'Welcome to Jovie',
      ])
    );
    expect(fake.update).toHaveBeenCalledTimes(2);
    expect(fake.writes[0].table).toBe(chatMessages);
  });

  it('does not append to an orphan another active profile claimed concurrently', async () => {
    const fake = transaction(
      [[], [{ id: 'raced-orphan', creatorProfileId: null }], [], []],
      false
    );
    const result = await ensureOnboardingFirstAction(fake.tx, input);
    expect(result).toMatchObject({ conversationId: 'new-chat', reused: false });
    expect(fake.writes[0].table).toBe(chatConversations);
    expect(
      fake.writes.every(write => write.value.conversationId !== 'raced-orphan')
    ).toBe(true);
  });

  it('refreshes only its marked continuation when a partial import becomes usable', async () => {
    const fallback = buildWelcomeMessage({
      displayName: input.displayName,
      outcome: 'Bring people to my single',
      release: null,
    });
    const fake = transaction([
      [{ id: 'saved-chat', messageId: 'handoff', content: fallback }],
      [],
      [{ id: 'finished-import', title: 'New Light' }],
    ]);
    await ensureOnboardingFirstAction(fake.tx, input);
    expect(fake.writes).toEqual([]);
    expect(fake.updates[0]).toEqual({
      table: chatMessages,
      value: { content: expect.stringContaining('?promotion=finished-import') },
    });
    expect(Object.keys(fake.updates[0].value)).toEqual(['content']);
    expect(fake.updates).toHaveLength(2);
    expect(mocks.ready).toHaveBeenCalledWith(fake.tx, {
      userId: input.userId,
      profileId: input.profileId,
    });
    expect(fake.update.mock.invocationCallOrder.at(-1)).toBeLessThan(
      mocks.ready.mock.invocationCallOrder[0]
    );
  });

  it('creates the handoff when no safe conversation exists', async () => {
    const fake = transaction([[], [], [], []]);
    expect(await ensureOnboardingFirstAction(fake.tx, input)).toMatchObject({
      conversationId: 'new-chat',
      reused: false,
    });
    expect(fake.writes[0]).toEqual({
      table: chatConversations,
      value: expect.objectContaining({
        creatorProfileId: input.profileId,
        userId: input.userId,
      }),
    });
    expect(fake.writes[1].value.content).toContain(
      '[Open your work](/app/library)'
    );
  });

  it('never creates a conversation or readiness from a background refresh without a marked handoff', async () => {
    const fake = transaction([[]]);
    expect(
      await ensureOnboardingFirstAction(fake.tx, {
        ...input,
        existingOnly: true,
      })
    ).toBeNull();
    expect(fake.writes).toEqual([]);
    expect(mocks.ready).not.toHaveBeenCalled();
    expect(fake.select).toHaveBeenCalledOnce();
  });

  it('preserves a carried reply already in the legacy transcript without a stable key', async () => {
    const fake = transaction([
      [],
      [{ id: 'saved-chat', creatorProfileId: input.profileId }],
      [{ role: 'user', content: 'My launch goal', toolCalls: null }],
      [],
    ]);
    await ensureOnboardingFirstAction(fake.tx, {
      ...input,
      initialReply: 'My launch goal',
    });
    expect(fake.writes).toHaveLength(1);
    expect(fake.writes[0].value.role).toBe('assistant');
  });

  it('does not record readiness if a conflicting message prevents the continuation from persisting', async () => {
    const fake = transaction(
      [
        [],
        [{ id: 'saved-chat', creatorProfileId: input.profileId }],
        [],
        [{ id: 'real-release', title: 'New Light' }],
      ],
      true,
      false
    );
    await expect(ensureOnboardingFirstAction(fake.tx, input)).rejects.toThrow(
      'Onboarding continuation did not persist'
    );
    expect(mocks.ready).not.toHaveBeenCalled();
  });

  it('gives carried user intent a stable key even after an assistant message is appended', async () => {
    const fake = transaction([
      [{ id: 'saved-chat', messageId: 'handoff' }],
      [],
      [],
      [{ id: 'saved-chat', messageId: 'handoff' }],
      [],
      [],
    ]);
    await ensureOnboardingFirstAction(fake.tx, {
      ...input,
      initialReply: 'My launch goal',
    });
    await ensureOnboardingFirstAction(fake.tx, {
      ...input,
      initialReply: 'My launch goal',
    });
    expect(fake.writes[0].value).toEqual(fake.writes[1].value);
    expect(fake.writes[0].value).toMatchObject({
      content: 'My launch goal',
      role: 'user',
    });
    expect(fake.writes[0].value.clientMessageId).toMatch(
      /^onboarding:reply:[a-f0-9]{64}$/
    );
    expect(fake.conflict).toHaveBeenCalledTimes(2);
  });
});

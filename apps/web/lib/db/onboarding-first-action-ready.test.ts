import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbOrTransaction } from '@/lib/db';

const mocks = vi.hoisted(() => ({ emit: vi.fn(), retention: vi.fn(() => 90) }));
vi.mock('@/lib/analytics/data-retention', () => ({
  getRetentionDays: mocks.retention,
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEventTx: mocks.emit }));

import { recordOnboardingFirstActionReady } from './onboarding-first-action-ready';

const input = { userId: 'owner', profileId: 'profile' };
function transaction(actor: unknown) {
  const where = vi.fn((_condition: SQL) => ({
    limit: vi.fn().mockResolvedValue(
      actor
        ? [
            {
              completedAt: new Date(Date.now() - 60_000),
              ...(actor as Record<string, unknown>),
            },
          ]
        : []
    ),
  }));
  const select = vi.fn(() => ({
    from: vi.fn(() => ({ innerJoin: vi.fn(() => ({ where })) })),
  }));
  return { tx: { select } as unknown as DbOrTransaction, where, select };
}

describe('source-ready offered receipt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.retention.mockReturnValue(90);
    mocks.emit.mockResolvedValue({ ok: true });
  });

  it('uses the enclosing handoff transaction and durable account classification', async () => {
    const fake = transaction({
      email: 'singer@musicmail.co',
      accountClass: null,
      isAdmin: false,
    });
    await recordOnboardingFirstActionReady(fake.tx, input);
    expect(
      new PgDialect().sqlToQuery(fake.where.mock.calls[0][0]).params
    ).toEqual([input.userId]);
    expect(mocks.emit).toHaveBeenCalledWith(
      fake.tx,
      'funnel_step',
      {
        funnel_id: 'artist_signup',
        step: 'first_action_ready',
        outcome: 'reached',
        surface: 'server',
        cohort: 'customer',
        value_definition: 'source_backed_private_draft_v1',
        source_kind: 'release',
        artifact_kind: 'creator_document',
        readiness: 'server_offered',
      },
      {
        eventIdentity: expect.stringMatching(
          /^onboarding:first-action-ready:v1:[a-f0-9]{64}$/
        ),
      }
    );
    expect(mocks.emit.mock.calls[0][2]).not.toHaveProperty(
      'intentional_action'
    );
    await recordOnboardingFirstActionReady(fake.tx, input);
    expect(mocks.emit.mock.calls[0][3]).toEqual(mocks.emit.mock.calls[1][3]);
  });

  it.each([
    { email: 'singer@musicmail.co', accountClass: 'agent', isAdmin: false },
    { email: 'singer@musicmail.co', accountClass: 'canary', isAdmin: false },
    { email: 'singer@musicmail.co', accountClass: null, isAdmin: true },
    { email: 'e2e+jovie-test@jov.ie', accountClass: null, isAdmin: false },
  ])(
    'classifies internal eligibility as synthetic, even for ordinary email: %j',
    async actor => {
      const fake = transaction(actor);
      await recordOnboardingFirstActionReady(fake.tx, input);
      expect(mocks.emit.mock.calls[0][2].cohort).toBe('synthetic');
    }
  );

  it('does not reopen eligibility after the receipt retention period', async () => {
    const fake = transaction({
      email: 'singer@musicmail.co',
      accountClass: null,
      isAdmin: false,
      completedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
    });
    await recordOnboardingFirstActionReady(fake.tx, input);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('fails closed when configured retention cannot cover the seven-day window', async () => {
    mocks.retention.mockReturnValue(2);
    const fake = transaction({
      email: 'singer@musicmail.co',
      accountClass: null,
      isAdmin: false,
    });
    await recordOnboardingFirstActionReady(fake.tx, input);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('does not invent a customer cohort when the actor row is missing', async () => {
    await recordOnboardingFirstActionReady(transaction(null).tx, input);
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});

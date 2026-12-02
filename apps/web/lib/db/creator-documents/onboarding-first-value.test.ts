import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ONBOARDING_FIRST_VALUE_DEFINITION } from '@/lib/onboarding/first-value';

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  record: vi.fn(),
  capture: vi.fn(),
  retention: vi.fn(() => 90),
}));
vi.mock('@/lib/analytics/data-retention', () => ({
  getRetentionDays: mocks.retention,
}));
vi.mock('@/lib/db', () => ({ db: { select: mocks.select } }));
vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: mocks.record,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));

import { recordOnboardingPrivateDraftValue } from './onboarding-first-value';

const input = {
  profileId: '22222222-2222-4222-8222-222222222222',
  userId: '11111111-1111-4111-8111-111111111111',
  documentId: '33333333-3333-4333-8333-333333333333',
  releaseId: '44444444-4444-4444-8444-444444444444',
};
const occurredAt = new Date('2026-11-29T12:00:00Z');
function proofRows(
  rows: Array<{ occurredAt: Date }>,
  actor: {
    email: string | null;
    accountClass: 'agent' | 'canary' | null;
    isAdmin: boolean;
    readinessCohort: string;
  } = {
    email: 'singer@musicmail.co',
    accountClass: null,
    isAdmin: false,
    readinessCohort: 'customer',
  }
) {
  const where = vi.fn((_condition: SQL) => ({
    limit: vi.fn().mockResolvedValue(rows.map(row => ({ ...row, ...actor }))),
  }));
  const chain = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where,
  };
  mocks.select.mockReturnValue(chain);
  return where;
}

describe('source-backed onboarding first value proof', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.retention.mockReturnValue(90);
    mocks.record.mockResolvedValue(undefined);
    mocks.capture.mockResolvedValue(undefined);
  });

  it('requires the exact persisted source, document, revision actor, and prior owned handoff', async () => {
    const where = proofRows([{ occurredAt }]);
    await recordOnboardingPrivateDraftValue(input);
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(query.params).toEqual(
      expect.arrayContaining([
        input.documentId,
        input.profileId,
        input.userId,
        input.releaseId,
        'creator_document',
        'release',
        'release_context',
        'active',
        'draft',
        'onboarding:first-action:v1',
        'assistant',
        'script',
        'OV | %',
      ])
    );
    expect(query.sql).toContain(
      '"creator_document_revisions"."created_by_user_id"'
    );
    expect(query.sql).toContain(
      '"chat_messages"."created_at" <= "creator_document_revisions"."created_at"'
    );
    expect(query.sql).toContain('"deleted_at" is null');
    expect(query.sql).toContain('creator_selected_work');
    expect(query.sql).toContain("interval '7 days'");
    expect(query.sql).toContain(
      '\"creator_profiles\".\"onboarding_completed_at\"'
    );
    expect(query.sql).not.toContain(
      '\"server_analytics_events\".\"occurred_at\" + interval'
    );
    expect(query.sql).toContain(
      '\"creator_document_revisions\".\"revision\" = \"creator_documents\".\"current_revision\"'
    );
    expect(query.sql).toContain('source_type');
    expect(query.params).toContain('ingested');
    expect(query.params).toContain('first_action_ready');
    expect(query.params).toContain(ONBOARDING_FIRST_VALUE_DEFINITION);
    expect(mocks.record).toHaveBeenCalledWith(
      {
        funnel: 'artist_signup',
        step: 'first_value',
        surface: 'server',
        cohort: 'customer',
      },
      {
        eventIdentity: expect.stringMatching(
          /^onboarding:first-value:v1:[a-f0-9]{64}$/
        ),
        occurredAt,
        firstValueDefinition: ONBOARDING_FIRST_VALUE_DEFINITION,
      }
    );
  });

  it('records nothing if the source is foreign, missing, draft, or lacks a durable handoff', async () => {
    proofRows([]);
    await recordOnboardingPrivateDraftValue(input);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('deduplicates retries and subsequent drafts for the same actor and profile', async () => {
    proofRows([{ occurredAt }]);
    await recordOnboardingPrivateDraftValue(input);
    await recordOnboardingPrivateDraftValue(input);
    await recordOnboardingPrivateDraftValue({
      ...input,
      documentId: 'another-draft',
    });
    const identities = mocks.record.mock.calls.map(
      call => call[1].eventIdentity
    );
    expect(new Set(identities).size).toBe(1);
    expect(identities[0]).not.toContain(input.userId);
    expect(identities[0]).not.toContain(input.profileId);
    await recordOnboardingPrivateDraftValue({
      ...input,
      userId: 'another-owner',
    });
    expect(mocks.record.mock.calls[3][1].eventIdentity).not.toBe(identities[0]);
  });

  it.each([
    {
      email: 'e2e+jovie-test@jov.ie',
      accountClass: null,
      isAdmin: false,
      readinessCohort: 'customer',
    },
    {
      email: 'singer@musicmail.co',
      accountClass: 'agent' as const,
      isAdmin: false,
      readinessCohort: 'customer',
    },
    {
      email: 'singer@musicmail.co',
      accountClass: null,
      isAdmin: true,
      readinessCohort: 'customer',
    },
    {
      email: 'singer@musicmail.co',
      accountClass: null,
      isAdmin: false,
      readinessCohort: 'synthetic',
    },
  ])(
    'keeps staff/test eligibility and durable account classes out of customer metrics: %j',
    async actor => {
      proofRows([{ occurredAt }], actor);
      await recordOnboardingPrivateDraftValue(input);
      expect(mocks.record.mock.calls[0][0].cohort).toBe('synthetic');
    }
  );

  it('fails closed for first-value measurement when retention is shorter than the cohort window', async () => {
    mocks.retention.mockReturnValue(2);
    await recordOnboardingPrivateDraftValue(input);
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('leaves a successful private save successful if proof lookup is unavailable', async () => {
    mocks.select.mockImplementation(() => {
      throw new Error('analytics unavailable');
    });
    await expect(
      recordOnboardingPrivateDraftValue(input)
    ).resolves.toBeUndefined();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.capture).toHaveBeenCalledOnce();
  });
});

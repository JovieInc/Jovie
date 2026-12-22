import { drizzle } from 'drizzle-orm/pg-proxy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/accounts/request-account-class.server', () => ({
  readRequestAccountClassHeader: async () => null,
}));

import type { DbOrTransaction } from '@/lib/db';
import {
  claimPrebuiltProfileForUser,
  ensureOnboardingUserRow,
  reservePrebuiltProfileForUser,
} from './finalize';

/**
 * Real drizzle SQL against a recording proxy (pg-proxy), so the tests pin the
 * statements Postgres receives: the per-user advisory lock and its order, the
 * owner-row upsert, and the non-regressing user status (profile-claim.tla.ts).
 */
const USER = '11111111-1111-4111-8111-111111111111';
const PROFILE = '22222222-2222-4222-8222-222222222222';

let statements: string[] = [];
let targetProfile: unknown[] = [];

function recordingTx(): DbOrTransaction {
  return drizzle(async (sql, _params, method) => {
    statements.push(sql);
    if (/^select .*"claim_token"/i.test(sql)) {
      return { rows: method === 'all' ? [targetProfile] : [] };
    }
    if (/returning/i.test(sql)) return { rows: [[PROFILE]] };
    return { rows: [] };
  }) as unknown as DbOrTransaction;
}

function profileRow(overrides: Partial<Record<string, unknown>> = {}) {
  const row = {
    id: PROFILE,
    userId: null,
    usernameNormalized: 'artist',
    displayName: 'Artist',
    settings: {},
    isClaimed: false,
    claimedAt: null,
    onboardingCompletedAt: null,
    claimToken: null,
    claimTokenExpiresAt: null,
    ...overrides,
  };
  return Object.values(row);
}

const indexOf = (pattern: RegExp) => statements.findIndex(s => pattern.test(s));
const LOCK =
  /pg_advisory_xact_lock\(hashtext\('jovie:onboarding-profile-owner'\)/;

beforeEach(() => {
  statements = [];
  targetProfile = profileRow();
});

describe('claimPrebuiltProfileForUser', () => {
  const claim = (finalizeOnboarding: boolean) =>
    claimPrebuiltProfileForUser(recordingTx(), {
      userId: USER,
      creatorProfileId: PROFILE,
      expectedUsername: 'artist',
      displayName: 'Artist',
      source: 'direct_profile_reserve',
      finalizeOnboarding,
    });

  it('serializes claims per user before reading the profile or the conflict check', async () => {
    await claim(true);
    const lock = indexOf(LOCK);
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(lock).toBeLessThan(indexOf(/for update/i));
  });

  it('moves a leftover owner claim row to the new owner instead of keeping it', async () => {
    await claim(true);
    const insert = statements.find(s =>
      /insert into "user_profile_claims"/.test(s)
    );
    expect(insert).toMatch(
      /on conflict \("creator_profile_id","role"\) do update set "user_id"/
    );
    expect(insert).not.toMatch(/do nothing/);
  });

  it('never re-activates a banned or suspended user on a finalized claim', async () => {
    await claim(true);
    const update = statements.find(s => /^update "users"/.test(s));
    expect(update).toMatch(
      /CASE WHEN "users"\."user_status" IN \('suspended', 'banned'\) THEN "users"\."user_status" ELSE 'active'::user_status_lifecycle END/
    );
  });

  it('never demotes an active, banned or suspended user on an unfinalized claim', async () => {
    await claim(false);
    const update = statements.find(s => /^update "users"/.test(s));
    expect(update).toMatch(
      /IN \('active', 'suspended', 'banned'\) THEN "users"\."user_status" ELSE 'onboarding_incomplete'::user_status_lifecycle END/
    );
  });
});

describe('reservePrebuiltProfileForUser', () => {
  it('locks the user and keeps a non-regressing status', async () => {
    await reservePrebuiltProfileForUser(recordingTx(), {
      userId: USER,
      creatorProfileId: PROFILE,
      expectedUsername: 'artist',
      displayName: 'Artist',
    });
    expect(indexOf(LOCK)).toBeLessThan(indexOf(/for update/i));
    const update = statements.find(s => /^update "users"/.test(s));
    expect(update).toMatch(/IN \('active', 'suspended', 'banned'\)/);
  });
});

describe('ensureOnboardingUserRow', () => {
  it('does not reset an existing active or banned row on conflict', async () => {
    await ensureOnboardingUserRow(recordingTx(), {
      clerkUserId: USER,
      userEmail: null,
    });
    const insert = statements.find(s => /insert into "users"/.test(s)) ?? '';
    const onConflict = insert.slice(insert.indexOf('on conflict'));
    expect(onConflict).toMatch(
      /"user_status" = CASE WHEN "users"\."user_status" IN \('active', 'suspended', 'banned'\) THEN "users"\."user_status"/
    );
  });
});

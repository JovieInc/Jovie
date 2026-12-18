import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));

import {
  type CustomerPopulationExclusions,
  isCustomerContactSource,
} from '@/lib/admin/customer-population';

const emptyExclusions = (
  networkContactKeys: string[] = []
): CustomerPopulationExclusions => ({
  userIds: new Set(),
  profileIds: new Set(),
  waitlistEntryIds: new Set(),
  networkContactKeys: new Set(networkContactKeys),
});

const row = (dedupeKey: string, email: string | null) => ({
  dedupeKey,
  email,
  userId: null,
  creatorProfileId: null,
  waitlistEntryId: null,
});

describe('network segment isolation (JOV-17532)', () => {
  it('never counts a network person as a customer', () => {
    const excluded = emptyExclusions(['handle:synthetic-angel']);
    expect(
      isCustomerContactSource(row('handle:synthetic-angel', null), excluded)
    ).toBe(false);
  });

  it('keeps customers that are not in the network segment', () => {
    const excluded = emptyExclusions(['handle:synthetic-angel']);
    expect(
      isCustomerContactSource(row('handle:synthetic-artist', null), excluded)
    ).toBe(true);
  });
});

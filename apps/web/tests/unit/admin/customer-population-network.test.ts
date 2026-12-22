import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  contactsTable: { name: 'contacts' },
  tableExists: true,
  networkRows: [] as Array<{ dedupeKey: string; segment: string }>,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => {
  const select = () => ({
    from: (table: unknown) => ({
      where: async () => {
        if (table !== state.contactsTable) return [];
        if (!state.tableExists)
          throw new Error('relation "contacts" does not exist');
        return state.networkRows;
      },
    }),
  });
  return {
    db: { select },
    doesTableExist: async () => state.tableExists,
  };
});
vi.mock('@/lib/db/schema/contacts', () => ({
  contacts: state.contactsTable,
}));
vi.mock('@/lib/accounts/internal-account', () => ({
  internalAccountSql: () => undefined,
  internalEmailSql: () => undefined,
  isInternalAccount: () => false,
}));

import {
  type CustomerPopulationExclusions,
  getCustomerPopulationExclusions,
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

  it('reads network dedupe keys from contacts', async () => {
    state.tableExists = true;
    state.networkRows = [
      { dedupeKey: 'handle:synthetic-angel', segment: 'network' },
    ];
    const excluded = await getCustomerPopulationExclusions();
    expect([...excluded.networkContactKeys]).toEqual([
      'handle:synthetic-angel',
    ]);
  });

  it('degrades to no network exclusions when contacts is not provisioned', async () => {
    state.tableExists = false;
    const excluded = await getCustomerPopulationExclusions();
    expect(excluded.networkContactKeys.size).toBe(0);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

// All DB calls are mocked — no real Postgres connection required.
const selectRows: Array<unknown[]> = [];
const insertResult = { value: [] as unknown[] };
const insertSpy = vi.fn();
const updateSpy = vi.fn();

// Rows the UPDATE can "match", keyed by assetId. The update mock honors the
// assetId captured from the WHERE clause so a regression that filters by the
// wrong assetId returns zero rows (and the function throws).
const updatableRowsByAssetId = new Map<string, unknown>();
const eqValues: unknown[] = [];

function makeSelectChain() {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    // ensure() awaits `.limit(1)` for the read; pop the next queued result set.
    limit: () => Promise.resolve(selectRows.shift() ?? []),
  };
  return chain;
}

function makeInsertChain() {
  const chain = {
    values: (...args: unknown[]) => {
      insertSpy(...args);
      return chain;
    },
    onConflictDoNothing: () => chain,
    returning: () => Promise.resolve(insertResult.value),
  };
  return chain;
}

function makeUpdateChain() {
  const chain = {
    set: (values: unknown) => {
      updateSpy(values);
      return chain;
    },
    where: () => chain,
    returning: () => {
      // The most-recent `eq(assetId, …)` value is the last string pushed by the
      // captured `eq` (creatorProfileId is also a string, so use whichever maps
      // to a known row).
      const matched = eqValues
        .filter((v): v is string => typeof v === 'string')
        .map(v => updatableRowsByAssetId.get(v))
        .find(Boolean);
      return Promise.resolve(matched ? [matched] : []);
    },
  };
  return chain;
}

vi.mock('@/lib/db', () => ({
  db: {
    select: () => makeSelectChain(),
    insert: () => makeInsertChain(),
    update: () => makeUpdateChain(),
  },
}));

// Capture the values passed to `eq(column, value)` so the update mock can model
// the WHERE filter, while keeping every other drizzle-orm export real.
vi.mock('drizzle-orm', async importActual => {
  const actual = await importActual<typeof import('drizzle-orm')>();
  return {
    ...actual,
    eq: (column: unknown, value: unknown) => {
      eqValues.push(value);
      return actual.eq(column as never, value as never);
    },
  };
});

vi.mock('@/lib/library/asset-share/token', () => ({
  generateLibraryAssetShareToken: () => 'fixed-token-000000000000',
}));

import {
  ensureLibraryAssetShareSettings,
  resolveLibraryAssetShareByToken,
  revokeLibraryAssetShareToken,
  updateLibraryAssetShareVisibility,
} from './asset-share.server';

const baseInput = {
  creatorProfileId: 'creator-1',
  assetId: 'release-abc',
  itemKind: 'release' as const,
  title: 'Performance Budget Release',
  artistHandle: 'tim',
  smartLinkPath: '/tim/performance-budget-release',
};

function shareRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'row-1',
    creatorProfileId: 'creator-1',
    assetId: 'release-abc',
    itemKind: 'release',
    visibility: 'private',
    shareSlug: 'performance-budget-release',
    accessToken: 'existing-token',
    tokenRevokedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

describe('ensureLibraryAssetShareSettings idempotency', () => {
  beforeEach(() => {
    selectRows.length = 0;
    insertResult.value = [];
    insertSpy.mockClear();
    updatableRowsByAssetId.clear();
    eqValues.length = 0;
  });

  it('returns the existing row matched by assetId without inserting', async () => {
    selectRows.push([shareRow()]); // findExistingShareRow → byAsset hit

    const result = await ensureLibraryAssetShareSettings(baseInput);

    expect(result.accessToken).toBe('existing-token');
    expect(result.shareSlug).toBe('performance-budget-release');
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it('keeps two tokens for two assets with the same name after a slug conflict', async () => {
    selectRows.push([shareRow()], [], []);
    const first = await ensureLibraryAssetShareSettings(baseInput);
    const secondRow = shareRow({
      assetId: 'second',
      accessToken: 'second-token',
    });
    insertSpy
      .mockImplementationOnce(() => {
        insertResult.value = [];
      })
      .mockImplementationOnce(() => {
        insertResult.value = [secondRow];
      });
    const second = await ensureLibraryAssetShareSettings({
      ...baseInput,
      assetId: 'second',
    });
    expect(first.accessToken).not.toBe(second.accessToken);
    expect(insertSpy.mock.calls[0][0].shareSlug).not.toBe(
      insertSpy.mock.calls[1][0].shareSlug
    );
    expect(eqValues).not.toContain(first.shareSlug);
  });

  it('inserts when no row exists', async () => {
    selectRows.push([]); // byAsset miss
    insertResult.value = [
      shareRow({ accessToken: 'fixed-token-000000000000' }),
    ];

    const result = await ensureLibraryAssetShareSettings(baseInput);

    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(result.accessToken).toBe('fixed-token-000000000000');
  });

  it('re-reads the winning row when the insert hits ON CONFLICT (race)', async () => {
    selectRows.push([]); // initial byAsset miss
    insertResult.value = []; // onConflictDoNothing → no row returned
    selectRows.push([shareRow({ accessToken: 'race-winner-token' })]); // re-read byAsset hit

    const result = await ensureLibraryAssetShareSettings(baseInput);

    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(result.accessToken).toBe('race-winner-token');
  });

  it('throws if the row is still missing after a conflict (genuine failure)', async () => {
    selectRows.push([]); // initial byAsset miss
    insertResult.value = []; // conflict, no row
    selectRows.push([]); // re-read byAsset miss

    await expect(ensureLibraryAssetShareSettings(baseInput)).rejects.toThrow(
      'Failed to ensure library asset share settings'
    );
  });
});

describe('updateLibraryAssetShareVisibility with an existing asset', () => {
  beforeEach(() => {
    selectRows.length = 0;
    insertResult.value = [];
    insertSpy.mockClear();
    updatableRowsByAssetId.clear();
    eqValues.length = 0;
  });

  it('updates only the requested assetId', async () => {
    selectRows.push([shareRow()]);

    updatableRowsByAssetId.set(
      'release-abc',
      shareRow({ assetId: 'release-abc', visibility: 'public' })
    );

    const result = await updateLibraryAssetShareVisibility({
      creatorProfileId: 'creator-1',
      assetId: 'release-abc',
      visibility: 'public',
      artistHandle: 'tim',
      itemKind: 'release',
      title: 'Performance Budget Release',
      smartLinkPath: '/tim/performance-budget-release',
    });

    expect(result.visibility).toBe('public');
    expect(result.assetId).toBe('release-abc');
  });

  it('revokeLibraryAssetShareToken targets only the requested assetId', async () => {
    selectRows.push([shareRow()]);

    updatableRowsByAssetId.set(
      'release-abc',
      shareRow({
        assetId: 'release-abc',
        accessToken: 'fixed-token-000000000000',
      })
    );

    const result = await revokeLibraryAssetShareToken({
      creatorProfileId: 'creator-1',
      assetId: 'release-abc',
      artistHandle: 'tim',
      itemKind: 'release',
      title: 'Performance Budget Release',
      smartLinkPath: '/tim/performance-budget-release',
    });

    expect(updateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        visibility: 'private',
        accessToken: 'fixed-token-000000000000',
        tokenRevokedAt: null,
      })
    );
    expect(result.assetId).toBe('release-abc');
    expect(result.accessToken).toBe('fixed-token-000000000000');
  });
});

describe('resolveLibraryAssetShareByToken (private share access)', () => {
  beforeEach(() => {
    selectRows.length = 0;
    insertResult.value = [];
    insertSpy.mockClear();
    updatableRowsByAssetId.clear();
    eqValues.length = 0;
  });

  it('resolves the settings and artist handle for a valid, non-revoked token', async () => {
    // The real query filters with `isNull(tokenRevokedAt)` in the WHERE clause —
    // a matching row here models a token that passed that predicate.
    selectRows.push([
      {
        settings: shareRow({ accessToken: 'valid-token' }),
        artistHandle: 'tim',
      },
    ]);

    const result = await resolveLibraryAssetShareByToken('valid-token');

    expect(result).toEqual({
      settings: shareRow({ accessToken: 'valid-token' }),
      artistHandle: 'tim',
    });
  });

  it('returns null (no leaked settings) for a token that does not match any non-revoked row', async () => {
    // Models a revoked or unknown token: the DB predicate excludes the row, so
    // the query returns no rows at all — the caller cannot distinguish "revoked"
    // from "never existed", which is the point (no information leak).
    selectRows.push([]);

    const result = await resolveLibraryAssetShareByToken(
      'revoked-or-unknown-token'
    );

    expect(result).toBeNull();
  });

  it('returns null when the joined artist handle is missing even though a settings row matched', async () => {
    selectRows.push([{ settings: shareRow(), artistHandle: null }]);

    const result = await resolveLibraryAssetShareByToken('valid-token');

    expect(result).toBeNull();
  });
});

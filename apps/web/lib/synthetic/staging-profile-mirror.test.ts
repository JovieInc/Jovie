import { describe, expect, it } from 'vitest';
import {
  buildUpsertSql,
  type ForeignKey,
  type MirrorTable,
  mergeRows,
  PARENT_TABLES,
  remapReferences,
  resolveReferences,
  SCRUBBED_COLUMNS,
  STAGING_PROFILE_MIRROR_HANDLES,
  scrubRow,
  snapshotCounts,
} from './staging-profile-mirror';

const fks: ForeignKey[] = [
  {
    table: 'creator_profiles',
    column: 'user_id',
    notNull: false,
    parentTable: 'users',
    parentColumn: 'id',
  },
  {
    table: 'creator_profiles',
    column: 'waitlist_entry_id',
    notNull: false,
    parentTable: 'waitlist_entries',
    parentColumn: 'id',
  },
  {
    table: 'social_links',
    column: 'creator_profile_id',
    notNull: true,
    parentTable: 'creator_profiles',
    parentColumn: 'id',
  },
  {
    table: 'release_artists',
    column: 'creator_profile_id',
    notNull: true,
    parentTable: 'creator_profiles',
    parentColumn: 'id',
  },
];

function snapshot(): Record<string, MirrorTable> {
  return {
    creator_profiles: {
      primaryKey: ['id'],
      rows: [{ id: 'p1', user_id: 'u1', waitlist_entry_id: 'w1' }],
    },
    social_links: {
      primaryKey: ['id'],
      rows: [{ id: 's1', creator_profile_id: 'p1' }],
    },
    release_artists: {
      primaryKey: ['id'],
      rows: [{ id: 'r1', creator_profile_id: 'someone-else' }],
    },
  };
}

describe('staging profile mirror', () => {
  it('mirrors Tim and the durable test handles, never the staging-owned fixture', () => {
    expect(STAGING_PROFILE_MIRROR_HANDLES[0]).toBe('tim');
    expect(STAGING_PROFILE_MIRROR_HANDLES).toContain('authqaprod');
    expect(STAGING_PROFILE_MIRROR_HANDLES).not.toContain('jovie-crawl-fixture');
  });

  it('never copies another profile as a parent', () => {
    expect(PARENT_TABLES.has('creator_profiles')).toBe(false);
  });

  it('asks for allowed parents, clears other nullable refs, drops rows tied to other profiles', () => {
    const result = resolveReferences(snapshot(), fks, {
      fetchable: PARENT_TABLES,
    });
    expect(result.wanted).toEqual([
      { table: 'users', column: 'id', values: ['u1'] },
    ]);
    expect(result.tables.creator_profiles.rows[0]).toMatchObject({
      user_id: 'u1',
      waitlist_entry_id: null,
    });
    expect(result.tables.social_links.rows).toHaveLength(1);
    expect(result.tables.release_artists.rows).toHaveLength(0);
    expect(result.cleared).toBe(1);
    expect(result.dropped).toBe(1);
  });

  it('clears a parent reference it is not allowed to fetch', () => {
    const result = resolveReferences(snapshot(), fks, {
      fetchable: new Set(),
    });
    expect(result.wanted).toEqual([]);
    expect(result.tables.creator_profiles.rows[0]?.user_id).toBeNull();
  });

  it('scrubs credentials and live billing ids', () => {
    const row = scrubRow({
      id: 'u1',
      email: 'a@b.c',
      clerk_id: 'x',
      better_auth_user_id: 'y',
      stripe_customer_id: 'cus_live',
      stripe_account_id: 'acct_live',
      claim_token: 'secret',
    });
    expect(row).toEqual({
      id: 'u1',
      email: 'a@b.c',
      clerk_id: null,
      better_auth_user_id: null,
      stripe_customer_id: null,
      stripe_account_id: null,
      claim_token: null,
    });
    expect(SCRUBBED_COLUMNS.has('email')).toBe(false);
  });

  it('merges rows once by primary key', () => {
    const tables = snapshot();
    expect(
      mergeRows(
        tables,
        'social_links',
        ['id'],
        [
          { id: 's1', creator_profile_id: 'p1' },
          { id: 's2', creator_profile_id: 'p1' },
        ]
      )
    ).toBe(1);
    expect(tables.social_links.rows).toHaveLength(2);
  });

  it('remaps a user onto the staging user that already owns the email', () => {
    const tables = remapReferences(
      {
        ...snapshot(),
        users: { primaryKey: ['id'], rows: [{ id: 'u1', email: 'a@b.c' }] },
      },
      fks,
      'users',
      'id',
      new Map([['u1', 'staging-u']])
    );
    expect(tables.users.rows[0]?.id).toBe('staging-u');
    expect(tables.creator_profiles.rows[0]?.user_id).toBe('staging-u');
  });

  it('reports counts only', () => {
    expect(snapshotCounts(snapshot())).toEqual({
      creator_profiles: 1,
      release_artists: 1,
      social_links: 1,
    });
  });

  it('builds a typed upsert keyed on the primary key', () => {
    expect(buildUpsertSql('social_links', ['id', 'url'], ['id'])).toBe(
      'insert into "social_links" ("id", "url") overriding system value select "id", "url" from json_populate_recordset(cast(null as "social_links"), cast($1 as json)) on conflict ("id") do update set "url" = excluded."url"'
    );
    expect(() => buildUpsertSql('bad;table', ['id'], ['id'])).toThrow();
  });
});

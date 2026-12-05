import { describe, expect, it, vi } from 'vitest';
import type {
  MirrorRow,
  MirrorSnapshot,
} from '@/lib/synthetic/staging-profile-mirror';
import {
  applySnapshot,
  collectSnapshot,
  type MirrorSql,
} from './staging-profile-mirror';

type Data = Record<string, MirrorRow[]>;

const FOREIGN_KEYS = [
  ['creator_profiles', 'user_id', true, 'users'],
  ['social_links', 'creator_profile_id', true, 'creator_profiles'],
  ['discog_releases', 'creator_profile_id', true, 'creator_profiles'],
  ['discog_releases', 'artist_id', false, 'artists'],
  ['tour_dates', 'creator_profile_id', true, 'creator_profiles'],
  ['tour_dates', 'venue_id', false, 'venues'],
].map(([child, col, notNull, parent]) => ({
  child,
  col,
  not_null: notNull,
  parent,
  parent_col: 'id',
}));

function production(): Data {
  return {
    users: [
      { id: 'u1', email: 'Tim@Example.com', clerk_id: 'clerk_prod' },
      { id: 'u2', email: 'qa@example.com' },
      { id: 'u3', email: 'someone@example.com' },
    ],
    creator_profiles: [
      {
        id: 'p1',
        username_normalized: 'tim',
        user_id: 'u1',
        is_public: true,
        stripe_customer_id: 'cus_prod',
      },
      {
        id: 'p2',
        username_normalized: 'authqaprod',
        user_id: 'u2',
        is_public: true,
      },
      {
        id: 'p3',
        username_normalized: 'someoneelse',
        user_id: 'u3',
        is_public: true,
      },
    ],
    social_links: [
      { id: 's1', creator_profile_id: 'p1' },
      { id: 's2', creator_profile_id: 'p2' },
      { id: 's3', creator_profile_id: 'p3' },
    ],
    discog_releases: [
      { id: 'r1', creator_profile_id: 'p1', artist_id: 'a1' },
      { id: 'r2', creator_profile_id: 'p1', artist_id: 'a-missing' },
    ],
    artists: [{ id: 'a1', spotify_id: 'sp-1' }],
    tour_dates: [{ id: 't1', creator_profile_id: 'p1', venue_id: 'v1' }],
  };
}

interface FakeOptions {
  stagingProfiles?: { id: string; username_normalized: string }[];
  stagingUsers?: { id: string; email: string }[];
  stagingArtists?: { id: string; spotify_id: string }[];
  rejectRow?: (table: string, row: MirrorRow) => boolean;
}

function fakeDatabase(data: Data, options: FakeOptions = {}) {
  const written: Data = {};
  const statements: string[] = [];
  const sql: MirrorSql = {
    async query(text, params = []) {
      statements.push(text);
      if (text.includes('pg_constraint')) return FOREIGN_KEYS;
      if (text.includes('pg_index')) return [{ attname: 'id' }];
      if (text.includes('information_schema.columns')) {
        const table = String(params[0]);
        const columns = new Set(
          (data[table] ?? []).flatMap(row => Object.keys(row))
        );
        return [...columns].map(column_name => ({ column_name }));
      }
      const select = text.match(/from "(\w+)" t where t\."(\w+)"::text = any/);
      if (select) {
        const [, table, column] = select;
        const wanted = new Set(params[0] as string[]);
        return (data[table!] ?? [])
          .filter(row => wanted.has(String(row[column!])))
          .map(row => ({ j: JSON.stringify(row) }));
      }
      if (text.includes('from creator_profiles where username_normalized')) {
        return options.stagingProfiles ?? [];
      }
      const natural = text.match(/as v from "(\w+)" where "(\w+)"::text/);
      if (natural) {
        const [, table, column] = natural;
        const wanted = new Set(params[0] as string[]);
        return (table === 'artists' ? (options.stagingArtists ?? []) : [])
          .filter(row => wanted.has(String(row[column as 'spotify_id'])))
          .map(row => ({ id: row.id, v: row[column as 'spotify_id'] }));
      }
      if (text.includes('from users where lower(email)')) {
        return options.stagingUsers ?? [];
      }
      const insert = text.match(/^insert into "(\w+)"/);
      if (insert) {
        const table = insert[1]!;
        const rows = JSON.parse(String(params[0])) as MirrorRow[];
        if (rows.some(row => options.rejectRow?.(table, row))) {
          throw new Error('constraint violation');
        }
        written[table] = [...(written[table] ?? []), ...rows];
        return [];
      }
      throw new Error(`unexpected query: ${text}`);
    },
  };
  return { sql, written, statements };
}

describe('staging profile mirror export', () => {
  it('copies only allowlisted profiles with their children and parents', async () => {
    const { sql, statements } = fakeDatabase(production());
    const { snapshot, receipt } = await collectSnapshot(sql);
    const ids = (table: string) =>
      (snapshot.tables[table]?.rows ?? []).map(row => row.id);

    expect(ids('creator_profiles')).toEqual(['p1', 'p2']);
    expect(ids('social_links')).toEqual(['s1', 's2']);
    expect(ids('users').sort()).toEqual(['u1', 'u2']);
    expect(ids('artists')).toEqual(['a1']);
    expect(ids('tour_dates')).toEqual(['t1']);
    // A reference to a row production doesn't have is cleared, not kept.
    expect(
      snapshot.tables.discog_releases?.rows.find(row => row.id === 'r2')
        ?.artist_id
    ).toBeNull();
    expect(snapshot.tables.tour_dates?.rows[0]?.venue_id).toBeNull();
    expect(snapshot.missingHandles).toContain('browse-ready-user');
    expect(snapshot.missingHandles).not.toContain('tim');
    // Sign-in and billing identifiers never leave production.
    expect(JSON.stringify(snapshot)).not.toMatch(/clerk_prod|cus_prod/);
    expect(receipt).toMatchObject({ mode: 'export', referencesCleared: 2 });
    expect(
      statements.every(text => !/^\s*(insert|update|delete)/i.test(text))
    ).toBe(true);
  });
});

describe('staging profile mirror import', () => {
  async function snapshot() {
    return (await collectSnapshot(fakeDatabase(production()).sql)).snapshot;
  }

  it('writes the copy, keeps staging-owned handles and maps users by email', async () => {
    const staging = fakeDatabase(production(), {
      stagingProfiles: [
        { id: 'staging-qa', username_normalized: 'authqaprod' },
      ],
      stagingUsers: [{ id: 'staging-u1', email: 'tim@example.com' }],
      stagingArtists: [{ id: 'staging-a1', spotify_id: 'sp-1' }],
    });
    const readPublished = vi.fn(async () => true);
    const receipt = await applySnapshot(
      staging.sql,
      await snapshot(),
      readPublished
    );

    expect(receipt).toMatchObject({
      mode: 'import',
      skippedHandles: ['authqaprod'],
      usersMapped: 1,
      artistsMapped: 1,
      converged: true,
      notServed: [],
    });
    expect(staging.written.creator_profiles).toEqual([
      expect.objectContaining({ id: 'p1', user_id: 'staging-u1' }),
    ]);
    expect(staging.written.social_links?.map(row => row.id)).toEqual(['s1']);
    // Credits point at the artist staging already holds for that Spotify id.
    expect(staging.written.artists).toEqual([
      { id: 'staging-a1', spotify_id: 'sp-1' },
    ]);
    expect(
      staging.written.discog_releases?.find(row => row.id === 'r1')?.artist_id
    ).toBe('staging-a1');
    // Parents are written before the rows that point at them.
    const order = staging.statements
      .map(text => text.match(/^insert into "(\w+)"/)?.[1])
      .filter(Boolean);
    expect(order.indexOf('users')).toBeLessThan(
      order.indexOf('creator_profiles')
    );
    expect(order.indexOf('creator_profiles')).toBeLessThan(
      order.indexOf('social_links')
    );
    expect(readPublished).toHaveBeenCalledWith('tim');
  });

  it('falls back row by row and reports rows staging refuses', async () => {
    const staging = fakeDatabase(production(), {
      rejectRow: (table, row) => table === 'tour_dates' && row.id === 't1',
    });
    const receipt = await applySnapshot(staging.sql, await snapshot(), () =>
      Promise.resolve(true)
    );

    expect(receipt.failed).toEqual({ tour_dates: 1 });
    expect(receipt.converged).toBe(true);
    expect(staging.written.discog_releases).toHaveLength(2);
  });

  it('is not converged when a profile row or a public profile fails', async () => {
    const staging = fakeDatabase(production(), {
      rejectRow: (table, row) =>
        table === 'creator_profiles' && row.id === 'p2',
    });
    const receipt = await applySnapshot(
      staging.sql,
      await snapshot(),
      async handle => handle !== 'tim'
    );

    expect(receipt.rootRowsFailed).toBe(1);
    expect(receipt.notServed).toEqual(['tim']);
    expect(receipt.converged).toBe(false);
  });

  it('refuses a snapshot from another schema', async () => {
    const staging = fakeDatabase({});
    await expect(
      applySnapshot(staging.sql, {
        ...(await snapshot()),
        schema: 'other',
      } as unknown as MirrorSnapshot)
    ).rejects.toThrow('Unexpected snapshot schema.');
  });
});

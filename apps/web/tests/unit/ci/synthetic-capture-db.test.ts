import { describe, expect, it } from 'vitest';
import {
  assertSyntheticCaptureDatabase,
  type CaptureQuery,
  isFixtureEmail,
  PEOPLE_TABLES,
  prepareSyntheticCaptureDatabase,
  SYNTHETIC_CAPTURE_DB_MARKER,
} from '../../synthetic-capture-db';

interface FakeDatabase {
  readonly populated?: readonly string[];
  readonly marker?: string | null;
  readonly emails?: readonly (string | null)[];
}

function fakeQuery(database: FakeDatabase) {
  const statements: string[] = [];
  const query: CaptureQuery = async text => {
    statements.push(text);
    if (text.includes('to_regclass')) return [{ present: true }];
    const exists = /from public\.(\w+)\) as populated/.exec(text);
    if (exists) {
      return [{ populated: database.populated?.includes(exists[1]) ?? false }];
    }
    if (text.includes('obj_description')) {
      return [{ marker: database.marker ?? null }];
    }
    if (text.includes('from public.users')) {
      return (database.emails ?? []).map(email => ({ email }));
    }
    return [];
  };
  return { query, statements };
}

describe('synthetic capture database (JOV-17969)', () => {
  it('refuses a database that already holds people rows and changes nothing', async () => {
    const { query, statements } = fakeQuery({ populated: ['leads'] });
    await expect(prepareSyntheticCaptureDatabase(query)).rejects.toThrow(
      /already holds rows in: leads/
    );
    expect(statements.some(text => text.startsWith('drop schema'))).toBe(false);
  });

  it('rebuilds an empty schema-only branch and stamps it', async () => {
    const { query, statements } = fakeQuery({});
    await prepareSyntheticCaptureDatabase(query);
    const writes = statements.filter(text => !text.startsWith('select'));
    expect(writes).toEqual([
      'drop schema if exists drizzle cascade',
      'drop schema if exists public cascade',
      'create schema public',
      `comment on schema public is '${SYNTHETIC_CAPTURE_DB_MARKER}'`,
    ]);
    expect(
      statements.filter(text => text.includes(') as populated'))
    ).toHaveLength(PEOPLE_TABLES.length);
  });

  it('fails a capture against a database that was not stamped', async () => {
    const { query } = fakeQuery({ marker: null });
    await expect(assertSyntheticCaptureDatabase(query)).rejects.toThrow(
      /not prepared/
    );
  });

  it('fails a capture when a real account is present', async () => {
    const { query } = fakeQuery({
      marker: SYNTHETIC_CAPTURE_DB_MARKER,
      emails: ['browse-admin+clerk_test@jov.ie', 'someone@gmail.com'],
    });
    await expect(assertSyntheticCaptureDatabase(query)).rejects.toThrow(
      /1 account\(s\)/
    );
  });

  it('passes a stamped database that holds only fixture accounts', async () => {
    const { query } = fakeQuery({
      marker: SYNTHETIC_CAPTURE_DB_MARKER,
      emails: ['e2e-admin-artist-1@jov.ie', 'booking@artist.example.com', null],
    });
    await expect(
      assertSyntheticCaptureDatabase(query)
    ).resolves.toBeUndefined();
  });

  it('treats only jov.ie and example domains as fixture accounts', () => {
    expect(isFixtureEmail('browse+clerk_test@jov.ie')).toBe(true);
    expect(isFixtureEmail('nadia@reverbandink.example')).toBe(true);
    expect(isFixtureEmail('person@example.com')).toBe(true);
    expect(isFixtureEmail('person@gmail.com')).toBe(false);
    expect(isFixtureEmail('person@jov.ie.evil.com')).toBe(false);
    expect(isFixtureEmail('person@notexample.com')).toBe(false);
  });
});

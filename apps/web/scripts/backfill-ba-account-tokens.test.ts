import { afterEach, describe, expect, it } from 'vitest';
import {
  assertBackfillSecretAllowed,
  NON_PRODUCTION_FALLBACK_SECRET,
} from '@/lib/auth/ba-token-encryption';
import {
  type AccountTokenRow,
  plaintextTokenColumns,
  runAccountTokenBackfill,
} from './backfill-ba-account-tokens';

const PLAIN = 'fixture-access-token';
const ENCRYPTED = '$ba$1$already-encrypted';

function row(partial: Partial<AccountTokenRow> = {}): AccountTokenRow {
  return {
    id: 'acct-1',
    access_token: null,
    refresh_token: null,
    id_token: null,
    ...partial,
  };
}

describe('ba_accounts token backfill', () => {
  afterEach(() => {
    delete process.env.BETTER_AUTH_SECRET;
    delete process.env.BETTER_AUTH_SECRETS;
    delete process.env.VERCEL_ENV;
  });

  it('plans only plaintext columns and never treats an envelope as plaintext', () => {
    expect(
      plaintextTokenColumns(
        row({
          access_token: PLAIN,
          refresh_token: ENCRYPTED,
          id_token: 'header.payload.sig',
        })
      )
    ).toEqual(['access_token', 'id_token']);
    expect(plaintextTokenColumns(row({ access_token: ENCRYPTED }))).toEqual([]);
  });

  it('is a dry-run unless apply is set, and does not echo token values', async () => {
    const seen: string[] = [];
    const db = {
      async selectBatch(afterId: string) {
        if (afterId) return [];
        return [row({ id: 'acct-1', access_token: PLAIN, id_token: PLAIN })];
      },
      async updateRow() {
        seen.push('update');
        return true;
      },
    };
    const encrypt = async (token: string) => `enc:${token}`;

    const dry = await runAccountTokenBackfill({
      apply: false,
      batchSize: 10,
      db,
      encrypt,
    });
    expect(dry.updatedRows).toBe(0);
    expect(dry.rowsWithPlaintext).toBe(1);
    expect(dry.plaintextColumns).toEqual({
      access_token: 1,
      refresh_token: 0,
      id_token: 1,
    });
    expect(seen).toEqual([]);
    expect(JSON.stringify(dry)).not.toContain(PLAIN);

    const applied = await runAccountTokenBackfill({
      apply: true,
      batchSize: 10,
      db,
      encrypt,
    });
    expect(applied.updatedRows).toBe(1);
    expect(seen).toEqual(['update']);
    expect(JSON.stringify(applied)).not.toContain(PLAIN);
  });

  it('refuses the non-production fallback secret', () => {
    delete process.env.BETTER_AUTH_SECRET;
    expect(() => assertBackfillSecretAllowed()).toThrow(/BETTER_AUTH_SECRET/);
    process.env.BETTER_AUTH_SECRET = NON_PRODUCTION_FALLBACK_SECRET;
    expect(() => assertBackfillSecretAllowed()).toThrow(/fallback secret/i);
    process.env.BETTER_AUTH_SECRET = 'a-real-production-secret-value-32chdr';
    expect(() => assertBackfillSecretAllowed()).not.toThrow();
  });
});

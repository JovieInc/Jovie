#!/usr/bin/env tsx
/**
 * Encrypt remaining plaintext ba_accounts access/refresh/id tokens with
 * Better Auth's cipher. Dry-run unless --apply. Never prints token values.
 *
 *   NODE_OPTIONS=--conditions=react-server pnpm --filter @jovie/web exec tsx scripts/backfill-ba-account-tokens.ts
 *   NODE_OPTIONS=--conditions=react-server pnpm --filter @jovie/web exec tsx scripts/backfill-ba-account-tokens.ts --apply
 *
 * Requires DATABASE_URL and BETTER_AUTH_SECRET (or BETTER_AUTH_SECRETS).
 * Refuses the non-production fallback secret.
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { neon } from '@neondatabase/serverless';
import {
  assertBackfillSecretAllowed,
  encryptOAuthToken,
  isBetterAuthOAuthCiphertext,
} from '@/lib/auth/ba-token-encryption';

const DEFAULT_BATCH_SIZE = 100;

export interface AccountTokenRow {
  id: string;
  access_token: string | null;
  refresh_token: string | null;
  id_token: string | null;
}

export interface AccountTokenBackfillReport {
  apply: boolean;
  scanned: number;
  rowsWithPlaintext: number;
  plaintextColumns: {
    access_token: number;
    refresh_token: number;
    id_token: number;
  };
  updatedRows: number;
  conflicts: number;
}

type TokenColumn = 'access_token' | 'refresh_token' | 'id_token';

const TOKEN_COLUMNS: TokenColumn[] = [
  'access_token',
  'refresh_token',
  'id_token',
];

export function plaintextTokenColumns(row: AccountTokenRow): TokenColumn[] {
  return TOKEN_COLUMNS.filter(column => {
    const value = row[column];
    return typeof value === 'string' && !isBetterAuthOAuthCiphertext(value);
  });
}

export interface AccountTokenBackfillDb {
  selectBatch(afterId: string, limit: number): Promise<AccountTokenRow[]>;
  updateRow(row: AccountTokenRow, next: AccountTokenRow): Promise<boolean>;
}

export async function runAccountTokenBackfill(options: {
  apply: boolean;
  batchSize: number;
  db: AccountTokenBackfillDb;
  encrypt: (token: string) => Promise<string>;
}): Promise<AccountTokenBackfillReport> {
  const report: AccountTokenBackfillReport = {
    apply: options.apply,
    scanned: 0,
    rowsWithPlaintext: 0,
    plaintextColumns: { access_token: 0, refresh_token: 0, id_token: 0 },
    updatedRows: 0,
    conflicts: 0,
  };
  let afterId = '';
  for (;;) {
    const batch = await options.db.selectBatch(afterId, options.batchSize);
    if (batch.length === 0) break;
    for (const row of batch) {
      report.scanned += 1;
      const plaintext = plaintextTokenColumns(row);
      if (plaintext.length === 0) continue;
      report.rowsWithPlaintext += 1;
      for (const column of plaintext) report.plaintextColumns[column] += 1;
      if (!options.apply) continue;
      const next = { ...row };
      for (const column of plaintext) {
        const value = row[column];
        if (!value) continue;
        try {
          next[column] = await options.encrypt(value);
        } catch (error) {
          const reason =
            error instanceof Error ? error.message : 'encrypt failed';
          throw new Error(
            `Failed to encrypt ba_accounts.${column} for id ${row.id}: ${reason}`
          );
        }
      }
      const updated = await options.db.updateRow(row, next);
      if (updated) report.updatedRows += 1;
      else report.conflicts += 1;
    }
    const last = batch[batch.length - 1];
    if (!last || last.id === afterId) break;
    afterId = last.id;
    if (batch.length < options.batchSize) break;
  }
  return report;
}

function databaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is required');
  if (!url.startsWith('postgres')) {
    throw new Error('DATABASE_URL must be a postgres URL');
  }
  return url;
}

function neonBackfillDb(url: string): AccountTokenBackfillDb {
  const sql = neon(url);
  return {
    async selectBatch(afterId, limit) {
      const rows = await sql`
        SELECT id, access_token, refresh_token, id_token
        FROM ba_accounts
        WHERE (${afterId} = '' OR id > ${afterId})
          AND (
            access_token IS NOT NULL
            OR refresh_token IS NOT NULL
            OR id_token IS NOT NULL
          )
        ORDER BY id
        LIMIT ${limit}
      `;
      return rows as AccountTokenRow[];
    },
    async updateRow(row, next) {
      const updated = await sql`
        UPDATE ba_accounts
        SET
          access_token = ${next.access_token},
          refresh_token = ${next.refresh_token},
          id_token = ${next.id_token}
        WHERE id = ${row.id}
          AND access_token IS NOT DISTINCT FROM ${row.access_token}
          AND refresh_token IS NOT DISTINCT FROM ${row.refresh_token}
          AND id_token IS NOT DISTINCT FROM ${row.id_token}
        RETURNING id
      `;
      return updated.length === 1;
    },
  };
}

export async function main(
  argv: string[]
): Promise<AccountTokenBackfillReport> {
  const { values } = parseArgs({
    args: argv,
    options: {
      apply: { type: 'boolean', default: false },
      'batch-size': { type: 'string', default: String(DEFAULT_BATCH_SIZE) },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) {
    console.log(
      'Usage: tsx scripts/backfill-ba-account-tokens.ts [--apply] [--batch-size 100]\n' +
        'Dry-run unless --apply. Never prints token values.'
    );
    return {
      apply: false,
      scanned: 0,
      rowsWithPlaintext: 0,
      plaintextColumns: { access_token: 0, refresh_token: 0, id_token: 0 },
      updatedRows: 0,
      conflicts: 0,
    };
  }
  const batchSize = Number.parseInt(values['batch-size'] ?? '', 10);
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) {
    throw new Error('--batch-size must be an integer from 1 to 1000');
  }
  assertBackfillSecretAllowed();
  const report = await runAccountTokenBackfill({
    apply: values.apply === true,
    batchSize,
    db: neonBackfillDb(databaseUrl()),
    encrypt: encryptOAuthToken,
  });
  console.log(JSON.stringify(report));
  return report;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    const message = error instanceof Error ? error.message : 'backfill failed';
    console.error(message);
    process.exitCode = 1;
  });
}

/**
 * CLI for the visual-regression setup job (JOV-17969): run against a fresh
 * schema-only Neon branch before migrations. See ./synthetic-capture-db.
 */

import { neon } from '@neondatabase/serverless';
import { assertSeedDatabaseTarget } from '../scripts/seed-database-guard';
import { prepareSyntheticCaptureDatabase } from './synthetic-capture-db';

async function main() {
  assertSeedDatabaseTarget({ scriptName: 'prepare-synthetic-capture-db' });
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const sql = neon(databaseUrl);
  await prepareSyntheticCaptureDatabase(text => sql.query(text));
  console.log('Capture database is empty and stamped for synthetic rows.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

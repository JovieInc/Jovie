import { neon } from '@neondatabase/serverless';
import { isTestAuthEmail } from '../../helpers/auth';
import {
  assertSyntheticCaptureDatabase,
  SyntheticCaptureDatabaseError,
} from '../../synthetic-capture-db';

/**
 * Admin captures leave the runner, so they may only render seeded rows for a
 * demo account (JOV-17969). Fails when the server's database was not prepared
 * as a synthetic capture database.
 */
export async function assertAdminCaptureDatabase(
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new SyntheticCaptureDatabaseError(
      'Admin captures need DATABASE_URL to prove the database is synthetic.'
    );
  }
  const sql = neon(databaseUrl);
  await assertSyntheticCaptureDatabase(text => sql.query(text));
}

/** Fails unless the session belongs to a test-auth demo account. */
export function assertAdminCaptureAccount(email: string | null): void {
  if (!email || !isTestAuthEmail(email)) {
    throw new SyntheticCaptureDatabaseError(
      'Admin captures must sign in as a test-auth demo account.'
    );
  }
}

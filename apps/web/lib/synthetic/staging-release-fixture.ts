import {
  evaluateStagingDbHostGuard,
  type GuardEnv,
} from '@/lib/startup/db-host-guard';

/** Run before importing the DB client or writing any synthetic staging rows. */
export function assertStagingReleaseFixtureDatabase(env: GuardEnv): void {
  if (env.JOVIE_ENV !== 'staging' || env.VERCEL_ENV === 'production') {
    throw new Error(
      'Staging fixture requires an explicit staging environment.'
    );
  }
  const verdict = evaluateStagingDbHostGuard({ env });
  if (!verdict.active || !verdict.checked || !verdict.ok) {
    throw new Error(
      `Staging fixture requires verified database isolation (${verdict.reason ?? 'unchecked'}).`
    );
  }
}

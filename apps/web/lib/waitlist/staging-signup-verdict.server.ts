import 'server-only';

import { serverFetch } from '@/lib/http/server-fetch';
import { resolveCommitSha } from '@/lib/observability/build-info';
import {
  databaseTargetIdentity,
  evaluateStagingDbHostGuard,
  readStagingDatabaseBoot,
} from '@/lib/startup/db-host-guard';
import type { GoldenPathVerdict } from './golden-path-admission';

const STAGING_ORIGIN = 'https://staging.jov.ie';

/**
 * Only the staging release workflow assigns this alias, after the exact
 * deployment passes attestation, the HTTP canary and interactive auth checks.
 * Re-read it on claim and on every reservation retry. A preview URL or a
 * request Host header cannot prove that this build passed those checks.
 * Undefined leaves the production evidence path in charge.
 */
export async function readStagingSignupVerdict(): Promise<
  GoldenPathVerdict | undefined
> {
  if (
    process.env.VERCEL_ENV !== 'preview' ||
    process.env.NEXT_PUBLIC_APP_URL !== STAGING_ORIGIN
  )
    return undefined;

  const boot = readStagingDatabaseBoot();
  const current = evaluateStagingDbHostGuard({ env: process.env });
  const deploymentId = process.env.VERCEL_DEPLOYMENT_ID;
  const sha = resolveCommitSha();
  if (
    !boot?.verdict.active ||
    !boot.verdict.checked ||
    !boot.verdict.ok ||
    !current.active ||
    !current.checked ||
    !current.ok ||
    !boot.target ||
    boot.target !== databaseTargetIdentity(process.env.DATABASE_URL) ||
    !deploymentId ||
    !/^dpl_[A-Za-z0-9]+$/.test(deploymentId) ||
    deploymentId !== boot.deploymentId ||
    !sha ||
    !/^[a-f0-9]{40}$/.test(sha)
  )
    return 'UNKNOWN';

  try {
    const response = await serverFetch(
      `${STAGING_ORIGIN}/api/health/build-info`,
      {
        cache: 'no-store',
        redirect: 'error',
        timeoutMs: 2500,
        context: 'Staging signup deployment identity',
      }
    );
    if (!response.ok) return 'UNKNOWN';
    const alias = await response.json();
    return alias.environment === 'preview' &&
      alias.commitSha === sha &&
      alias.deploymentId === deploymentId
      ? 'ELIGIBLE'
      : 'UNKNOWN';
  } catch {
    return 'UNKNOWN';
  }
}

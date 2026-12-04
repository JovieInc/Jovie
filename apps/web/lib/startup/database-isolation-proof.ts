import { createHmac } from 'node:crypto';
import {
  databaseTargetIdentity,
  evaluateStagingDbHostGuard,
  type GuardEnv,
  readStagingDatabaseBoot,
} from './db-host-guard';

export const PREVIEW_DATABASE_PROOF_SCHEMA = 'jovie.preview-db-isolation/v1';

interface BuildIdentity {
  readonly commitSha?: string;
  readonly deploymentId?: string;
  readonly environment?: string;
}

export function fingerprintDatabaseTarget(
  databaseUrl: string | undefined,
  secret: string | undefined
): string | null {
  const target = databaseTargetIdentity(databaseUrl);
  if (!target || !secret || secret.length < 16) return null;
  return createHmac('sha256', secret)
    .update(`${PREVIEW_DATABASE_PROOF_SCHEMA}\0${target}`)
    .digest('hex');
}

/** Reads the actual boot verdict; a request cannot manufacture a successful boot. */
export function createPreviewDatabaseIsolationProof(
  build: BuildIdentity,
  env: GuardEnv = process.env
) {
  const boot = readStagingDatabaseBoot();
  const current = evaluateStagingDbHostGuard({ env });
  const target = databaseTargetIdentity(env.DATABASE_URL);
  const startupChecked = Boolean(
    boot?.verdict.active && boot.verdict.checked && boot.verdict.ok
  );
  const matchesBoot = Boolean(
    target &&
      target === boot?.target &&
      build.deploymentId &&
      build.deploymentId === boot?.deploymentId
  );
  const fingerprint = fingerprintDatabaseTarget(
    env.DATABASE_URL,
    env.CRON_SECRET
  );
  const ok = Boolean(
    startupChecked &&
      matchesBoot &&
      current.active &&
      current.checked &&
      current.ok &&
      env.VERCEL_ENV === 'preview' &&
      build.environment === 'preview' &&
      /^[a-f0-9]{40}$/.test(build.commitSha ?? '') &&
      /^dpl_[A-Za-z0-9]+$/.test(build.deploymentId ?? '') &&
      fingerprint
  );
  return {
    schema: PREVIEW_DATABASE_PROOF_SCHEMA,
    appSha: build.commitSha ?? null,
    deploymentId: build.deploymentId ?? null,
    environment: build.environment ?? null,
    active: current.active,
    checked: startupChecked && current.checked,
    startupChecked,
    ok,
    databaseTargetFingerprint: ok ? fingerprint : null,
  };
}

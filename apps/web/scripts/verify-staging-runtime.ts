#!/usr/bin/env tsx
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {
  fingerprintDatabaseTarget,
  PREVIEW_DATABASE_PROOF_SCHEMA,
} from '../lib/startup/database-isolation-proof';
import {
  evaluateStagingDbHostGuard,
  type GuardEnv,
} from '../lib/startup/db-host-guard';

interface Deadline {
  signal: AbortSignal;
  run<T>(operation: () => T | PromiseLike<T>): Promise<T>;
  dispose(): void;
}
interface ProtectedOrigin {
  createAbsoluteDeadline(timeout: number, label: string): Deadline;
  bootstrapOriginBoundAccess(
    origin: string,
    options: {
      fetchImpl: typeof fetch;
      bypassSecret?: string;
      expectedCommitSha: string;
      expectedDeploymentOrigin: string;
      expectedEnvironment: 'preview';
      deadline: Deadline;
      maskLineWriter: (line: string) => void;
    }
  ): Promise<{ buildInfo: { deploymentId?: string }; cookieHeader: string }>;
  buildOriginBoundCookieRequest(
    url: URL,
    options: { cookieHeader: string }
  ): {
    url: URL;
    options: RequestInit;
  };
  assertExactProbeResponse(response: Response, requestedUrl: URL): void;
}
const protectedOrigin: ProtectedOrigin = createRequire(import.meta.url)(
  './vercel-protected-origin.cjs'
);

/**
 * The staging alias the Golden Path gate walks. The proof reads the alias
 * itself and binds it to the exact deployment ID the release job produced, so
 * an alias that moved to another deployment fails closed (JOV-16647).
 */
const STAGING_ALIAS_ORIGIN = 'https://staging.jov.ie';
const EXACT_DEPLOYMENT_ORIGIN =
  /^https:\/\/jovie-[a-z0-9-]+-jovie\.vercel\.app$/;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface ProofRequest {
  deploymentId: string | undefined;
  url: URL;
  options: RequestInit;
}

/** Exact protected deployment: bypass-bootstrapped, origin-bound cookie. */
async function exactDeploymentProofRequest(
  env: GuardEnv,
  origin: string,
  appSha: string,
  fetchImpl: typeof fetch,
  deadline: Deadline
): Promise<ProofRequest> {
  const access = await protectedOrigin.bootstrapOriginBoundAccess(origin, {
    fetchImpl,
    bypassSecret:
      env.PLAYWRIGHT_VERCEL_BYPASS_SECRET ??
      env.VERCEL_AUTOMATION_BYPASS_SECRET,
    expectedCommitSha: appSha,
    expectedDeploymentOrigin: origin,
    expectedEnvironment: 'preview',
    deadline,
    // Bootstrap custody never goes to browser logs or receipt artifacts.
    maskLineWriter: () => undefined,
  });
  const request = protectedOrigin.buildOriginBoundCookieRequest(
    new URL('/api/health/db', origin),
    { cookieHeader: access.cookieHeader }
  );
  return { deploymentId: access.buildInfo.deploymentId, ...request };
}

/**
 * The public staging alias: no Vercel bypass credential is ever attached to
 * it. Its own build-info must name the candidate SHA, the preview environment
 * and (checked by the caller) the exact deployment ID the release job made.
 */
async function aliasProofRequest(
  origin: string,
  appSha: string,
  fetchImpl: typeof fetch,
  deadline: Deadline
): Promise<ProofRequest> {
  const buildInfoUrl = new URL('/api/health/build-info', origin);
  const response = await deadline.run(() =>
    fetchImpl(buildInfoUrl, {
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      redirect: 'manual',
      signal: deadline.signal,
    })
  );
  protectedOrigin.assertExactProbeResponse(response, buildInfoUrl);
  if (response.status !== 200)
    throw new Error('Staging alias build identity is unavailable.');
  const build: unknown = await deadline.run(() => response.json());
  if (
    !record(build) ||
    build.commitSha !== appSha ||
    build.environment !== 'preview' ||
    typeof build.deploymentId !== 'string'
  ) {
    throw new Error('Staging alias serves a different build.');
  }
  return {
    deploymentId: build.deploymentId,
    url: new URL('/api/health/db', origin),
    options: { redirect: 'manual' },
  };
}

/** The only network operations before the journey are a bounded build read and an authenticated DB read. */
export async function verifyStagingRuntime(
  env: GuardEnv,
  fetchImpl = globalThis.fetch
): Promise<void> {
  const origin = env.BASE_URL ?? '';
  const appSha = env.EXPECTED_COMMIT_SHA ?? '';
  const deploymentId = env.PROD_CERT_DEPLOYMENT_ID ?? '';
  const isolation = evaluateStagingDbHostGuard({ env });
  const fingerprint = fingerprintDatabaseTarget(
    env.DATABASE_URL,
    env.CRON_SECRET
  );
  const viaAlias = origin === STAGING_ALIAS_ORIGIN;
  if (
    !(viaAlias || EXACT_DEPLOYMENT_ORIGIN.test(origin)) ||
    env.PLAYWRIGHT_TEST_BASE_URL !== origin ||
    env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN !== origin ||
    env.EXPECTED_VERCEL_ENVIRONMENT !== 'preview' ||
    !/^[a-f0-9]{40}$/.test(appSha) ||
    !/^dpl_[A-Za-z0-9]+$/.test(deploymentId) ||
    !isolation.active ||
    !isolation.checked ||
    !isolation.ok ||
    !fingerprint
  ) {
    throw new Error(
      'Preview runtime database proof requires exact isolated custody.'
    );
  }
  const deadline = protectedOrigin.createAbsoluteDeadline(
    60_000,
    'Preview runtime database proof'
  );
  try {
    const request = viaAlias
      ? await aliasProofRequest(origin, appSha, fetchImpl, deadline)
      : await exactDeploymentProofRequest(
          env,
          origin,
          appSha,
          fetchImpl,
          deadline
        );
    if (request.deploymentId !== deploymentId) {
      throw new Error('Preview runtime database proof deployment differs.');
    }
    const headers = new Headers(request.options.headers);
    headers.set('Authorization', `Bearer ${env.CRON_SECRET}`);
    const response = await deadline.run(() =>
      fetchImpl(request.url, {
        ...request.options,
        headers,
        signal: deadline.signal,
      })
    );
    protectedOrigin.assertExactProbeResponse(response, request.url);
    if (response.status !== 200)
      throw new Error('Preview runtime database proof is unavailable.');
    const body: unknown = await deadline.run(() => response.json());
    const details = record(body) && record(body.details) ? body.details : null;
    const proof =
      details && record(details.previewIsolation)
        ? details.previewIsolation
        : null;
    if (
      !record(body) ||
      body.ok !== true ||
      !proof ||
      proof.schema !== PREVIEW_DATABASE_PROOF_SCHEMA ||
      proof.appSha !== appSha ||
      proof.deploymentId !== deploymentId ||
      proof.environment !== 'preview' ||
      proof.active !== true ||
      proof.checked !== true ||
      proof.ok !== true ||
      proof.startupChecked !== true ||
      proof.databaseTargetFingerprint !== fingerprint
    ) {
      throw new Error(
        'Preview runtime database proof is missing or mismatched.'
      );
    }
  } finally {
    deadline.dispose();
  }
}

export async function runVerifiedStagingRuntime(
  args: string[],
  env: GuardEnv & Pick<NodeJS.ProcessEnv, 'NODE_ENV'> = process.env,
  run: typeof spawnSync = spawnSync,
  verify: (env: GuardEnv) => Promise<void> = verifyStagingRuntime,
  report: (message: string) => void = message => console.error(message)
): Promise<number> {
  const [separator, program, ...programArgs] = args;
  if (separator !== '--' || !program)
    throw new Error('Preview runtime proof requires an explicit command.');
  try {
    await verify(env);
  } catch {
    report('Preview runtime database proof failed; no journey started.');
    return 78; // Binding/DB safety failure; never an advisory journey failure.
  }
  const childEnv: NodeJS.ProcessEnv = { ...env };
  // The paid claim-checkout walk resets its fixed canary through the
  // bearer-gated canary-reset route, so that caller (and only that caller)
  // keeps the reset bearer. Every control-plane token is still stripped.
  const keepResetBearer = env.STAGING_CANARY_KEEP_RESET_BEARER === '1';
  delete childEnv.STAGING_CANARY_KEEP_RESET_BEARER;
  for (const name of [
    ...(keepResetBearer ? [] : ['CRON_SECRET']),
    'DOPPLER_TOKEN',
    'STAGING_DOPPLER_TOKEN',
    'DATABASE_URL_MAIN',
    'PROD_DATABASE_URL',
    'VERCEL_TOKEN',
    'NEON_API_KEY',
  ])
    delete childEnv[name];
  const result = run(program, programArgs, { env: childEnv, stdio: 'inherit' });
  return result.status ?? 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runVerifiedStagingRuntime(process.argv.slice(2))
    .then(status => {
      process.exitCode = status;
    })
    .catch(() => {
      console.error(
        'Preview runtime database proof failed; no journey started.'
      );
      process.exitCode = 78;
    });
}

import { pathToFileURL } from 'node:url';
import { command } from '../../.github/scripts/staging-release-source.mjs';

const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;
const ORIGIN = /^https:\/\/jovie-[a-z0-9-]+-jovie\.vercel\.app$/;
const ALIAS = 'staging.jov.ie';
const BUILD_INFO_URL = `https://${ALIAS}/api/health/build-info`;
const DEFAULT_ATTEMPTS = 15;
const DEFAULT_SLEEP_MS = 4_000;
const REQUEST_TIMEOUT_MS = 5_000;

/**
 * Point the shared Stripe TEST webhook alias at the exact same-build Preview
 * before paid certification. Staging Controller still owns tip advancement;
 * this only rewinds the alias under the shared staging-mutation FIFO so
 * assertStripeProviderRoute can observe SHA + dpl match (JOV-9854).
 *
 * @param {{
 *   expectedSha: string,
 *   deploymentId: string,
 *   deploymentUrl: string,
 *   vercelOrgId: string,
 *   execute?: (args: string[], encoding?: BufferEncoding | 'buffer') => unknown,
 *   fetchImpl?: typeof fetch,
 *   sleep?: (ms: number) => Promise<void>,
 *   attempts?: number,
 *   sleepMs?: number,
 * }} options
 */
export async function bindStagingAliasForCert(options) {
  const {
    expectedSha,
    deploymentId,
    deploymentUrl,
    vercelOrgId,
    execute = (args, encoding = 'utf8') =>
      command(args, {
        encoding,
        timeout: 120_000,
        maxBuffer: 16 * 1024 * 1024,
      }),
    fetchImpl = globalThis.fetch,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    attempts = DEFAULT_ATTEMPTS,
    sleepMs = DEFAULT_SLEEP_MS,
  } = options;

  if (
    !SHA.test(expectedSha ?? '') ||
    !DEPLOYMENT.test(deploymentId ?? '') ||
    !ORIGIN.test(deploymentUrl ?? '') ||
    typeof vercelOrgId !== 'string' ||
    !vercelOrgId
  ) {
    throw new Error(
      'Exact same-build Preview identity is required to bind staging.jov.ie.'
    );
  }

  execute([
    './node_modules/.bin/vercel',
    'alias',
    'set',
    deploymentUrl,
    ALIAS,
    '--scope',
    vercelOrgId,
  ]);

  for (let attempt = 1; attempt <= attempts; attempt++) {
    let runtime = null;
    try {
      const response = await fetchImpl(BUILD_INFO_URL, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (
        response.status === 200 &&
        !response.redirected &&
        response.url === BUILD_INFO_URL
      ) {
        const body = await response.text();
        if (body.length <= 8_192) runtime = JSON.parse(body);
      }
    } catch {
      runtime = null;
    }

    if (
      runtime &&
      runtime.commitSha === expectedSha &&
      runtime.deploymentId === deploymentId &&
      runtime.environment === 'preview'
    ) {
      console.log(
        `${ALIAS} owns exact READY Preview ${deploymentId} at ${expectedSha}.`
      );
      return {
        alias: ALIAS,
        commitSha: expectedSha,
        deploymentId,
        origin: deploymentUrl,
      };
    }

    if (attempt === attempts) {
      throw new Error(
        `${ALIAS} did not converge to ${deploymentId} at ${expectedSha}.`
      );
    }
    await sleep(sleepMs);
  }

  throw new Error(
    `${ALIAS} did not converge to ${deploymentId} at ${expectedSha}.`
  );
}

export async function runBindStagingAliasForCert(env = process.env) {
  return bindStagingAliasForCert({
    expectedSha: env.EXPECTED_COMMIT_SHA,
    deploymentId: env.EXPECTED_DEPLOYMENT_ID,
    deploymentUrl: env.DEPLOYMENT_URL,
    vercelOrgId: env.VERCEL_ORG_ID,
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runBindStagingAliasForCert().catch(error => {
    console.error(
      `::error::${error instanceof Error ? error.message : 'Staging alias bind failed.'}`
    );
    process.exitCode = 1;
  });
}

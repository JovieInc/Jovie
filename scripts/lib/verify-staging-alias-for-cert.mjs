import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runGh } from '../../packages/api-client/gh.ts';

const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;
const ALIAS = 'staging.jov.ie';
const BUILD_INFO_URL = `https://${ALIAS}/api/health/build-info`;
const REQUEST_TIMEOUT_MS = 5_000;

/**
 * The Staging Controller owns the public alias. Certify Checkout only when
 * its fixed Stripe TEST route already reaches the expected Preview.
 * @param {{
 *   expectedSha?: string,
 *   deploymentId?: string,
 *   fetchImpl?: typeof fetch,
 *   sleep?: (ms: number) => Promise<void>,
 *   isDescendant?: (baseSha: string, servedSha: string) => boolean | Promise<boolean>,
 *   attempts?: number,
 *   sleepMs?: number,
 * }} options
 */
export async function verifyStagingAliasForCert({
  expectedSha,
  deploymentId,
  fetchImpl = globalThis.fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  isDescendant = () => false,
  attempts = 15,
  sleepMs = 4_000,
}) {
  if (!SHA.test(expectedSha ?? '') || !DEPLOYMENT.test(deploymentId ?? '')) {
    throw new Error(
      'Exact same-build Preview identity is required for Checkout certification.'
    );
  }

  let runtime = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    runtime = null;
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
      runtime?.commitSha === expectedSha &&
      runtime?.deploymentId === deploymentId &&
      runtime?.environment === 'preview'
    ) {
      console.log(
        `${ALIAS} owns exact Preview ${deploymentId} at ${expectedSha}.`
      );
      return { alias: ALIAS, commitSha: expectedSha, deploymentId };
    }
    if (attempt < attempts) await sleep(sleepMs);
  }

  // Staging can advance independently of production while certification is
  // queued. A verified descendant makes the old Checkout target unavailable.
  if (
    runtime?.environment === 'preview' &&
    typeof runtime.commitSha === 'string' &&
    typeof runtime.deploymentId === 'string' &&
    SHA.test(runtime.commitSha) &&
    DEPLOYMENT.test(runtime.deploymentId) &&
    runtime.commitSha !== expectedSha &&
    (await isDescendant(expectedSha, runtime.commitSha))
  ) {
    console.log(
      `::notice title=Checkout Preview superseded::${ALIAS} serves newer Preview ${runtime.deploymentId} at ${runtime.commitSha}; Checkout certification for ${expectedSha} is skipped.`
    );
    return null;
  }

  throw new Error(
    `Checkout certification requires ${ALIAS} to serve exact Preview ${deploymentId} at ${expectedSha}. Wait for the Staging Controller to bind that generation.`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  verifyStagingAliasForCert({
    expectedSha: process.env.EXPECTED_COMMIT_SHA,
    deploymentId: process.env.EXPECTED_DEPLOYMENT_ID,
    isDescendant: async (baseSha, servedSha) => {
      const result = await runGh(
        ['api', 'repos/JovieInc/Jovie/compare/' + baseSha + '...' + servedSha],
        { maxAttempts: 1, maxWaitMs: 0 }
      );
      if (result.code !== 0) {
        throw new Error(
          `Could not prove staging Preview ancestry (${result.deferred ? 'GitHub quota deferred' : `gh exit ${result.code}`}).`
        );
      }
      return JSON.parse(result.stdout).status === 'ahead';
    },
  })
    .then(result => {
      if (process.env.GITHUB_OUTPUT) {
        appendFileSync(
          process.env.GITHUB_OUTPUT,
          `verified=${result !== null}\n`
        );
      }
    })
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

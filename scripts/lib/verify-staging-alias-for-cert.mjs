import { pathToFileURL } from 'node:url';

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
 *   attempts?: number,
 *   sleepMs?: number,
 * }} options
 */
export async function verifyStagingAliasForCert({
  expectedSha,
  deploymentId,
  fetchImpl = globalThis.fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  attempts = 15,
  sleepMs = 4_000,
}) {
  if (!SHA.test(expectedSha ?? '') || !DEPLOYMENT.test(deploymentId ?? '')) {
    throw new Error(
      'Exact same-build Preview identity is required for Checkout certification.'
    );
  }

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
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

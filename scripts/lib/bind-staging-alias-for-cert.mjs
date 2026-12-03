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
 * Floor commit that introduced bind-staging-alias-for-cert (JOV-9854 / #27470).
 * Binding a Preview older than this floor rewinds staging.jov.ie off HAS_ALIAS
 * tips and steals Staging Controller work (ONB-116 / ONB-117).
 */
export const STAGING_ALIAS_FLOOR_SHA =
  'b7ca9217041f65a5e26dab3fdc1109fa31af342b';

/**
 * Bind jobs check out with `fetch-depth: 1`. Without fetching the floor and
 * expected tips (and unshallowing when the cut still blocks `merge-base`),
 * `merge-base --is-ancestor` fails closed for every SHA — including valid
 * HAS_ALIAS tips (JOV-16368 / ONB-117).
 *
 * @param {{
 *   expectedSha: string,
 *   execute: (args: string[], encoding?: BufferEncoding | 'buffer') => unknown,
 *   floorSha?: string,
 * }} options
 */
export function ensureFloorAncestryVisible({
  expectedSha,
  execute,
  floorSha = STAGING_ALIAS_FLOOR_SHA,
}) {
  const fetchTips = () => {
    execute([
      'git',
      'fetch',
      '--no-tags',
      '--filter=blob:none',
      'origin',
      floorSha,
      expectedSha,
    ]);
  };

  const ancestryConnected = () => {
    try {
      execute(['git', 'merge-base', floorSha, expectedSha]);
      return true;
    } catch {
      return false;
    }
  };

  fetchTips();

  if (!ancestryConnected()) {
    try {
      execute([
        'git',
        'fetch',
        '--no-tags',
        '--filter=blob:none',
        '--unshallow',
        'origin',
      ]);
    } catch {
      // Already unshallow or a concurrent heal finished first.
    }
    fetchTips();
  }

  if (!ancestryConnected()) {
    throw new Error(
      `Cannot evaluate staging-alias floor ancestry for ${expectedSha} against ${floorSha} (shallow or missing history after fetch).`
    );
  }
}

/**
 * @param {{
 *   expectedSha: string,
 *   execute: (args: string[], encoding?: BufferEncoding | 'buffer') => unknown,
 *   isAncestor?: (older: string, newer: string) => boolean,
 *   ensureVisible?: boolean,
 * }} options
 */
export function assertExpectedShaHasAliasFloor({
  expectedSha,
  execute,
  isAncestor,
  ensureVisible = isAncestor === undefined,
}) {
  if (ensureVisible) {
    ensureFloorAncestryVisible({ expectedSha, execute });
  }

  const checkAncestor =
    isAncestor ??
    ((older, newer) => {
      try {
        execute(['git', 'merge-base', '--is-ancestor', older, newer]);
        return true;
      } catch {
        return false;
      }
    });

  if (!checkAncestor(STAGING_ALIAS_FLOOR_SHA, expectedSha)) {
    throw new Error(
      `Refusing to bind ${ALIAS} to ${expectedSha}: target lacks staging-alias floor ${STAGING_ALIAS_FLOOR_SHA} (would steal a HAS_ALIAS tip / rewind to an older prod Preview).`
    );
  }
}

/**
 * Point the shared Stripe TEST webhook alias at the exact same-build Preview
 * before paid certification. Staging Controller still owns tip advancement;
 * this rewinds the alias so assertStripeProviderRoute can observe SHA + dpl
 * match (JOV-9854). Tip safety is the floor guard + post-alias build-info
 * proof (not membership in SC's staging-mutation FIFO).
 *
 * @param {{
 *   expectedSha: string,
 *   deploymentId: string,
 *   deploymentUrl: string,
 *   vercelOrgId: string,
 *   execute?: (args: string[], encoding?: BufferEncoding | 'buffer') => unknown,
 *   isAncestor?: (older: string, newer: string) => boolean,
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
    isAncestor,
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

  assertExpectedShaHasAliasFloor({
    expectedSha,
    execute,
    isAncestor,
    // Injected isAncestor means the caller owns ancestry; skip deepen.
    ensureVisible: isAncestor === undefined,
  });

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

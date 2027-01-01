import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  command,
  completeRunListing,
  resolveStagingReleaseSource,
} from '../../.github/scripts/staging-release-source.mjs';
import { resolveCurrentProPriceId } from '../../apps/web/lib/stripe/price-id-mapping.ts';

/**
 * @typedef {{
 *   signal: AbortSignal,
 *   run: <T>(operation: () => T | PromiseLike<T>) => Promise<T>,
 *   dispose: () => void,
 * }} ProbeDeadline
 */

// The web verifier is CommonJS. Declare the operations this script uses at the boundary.
const loadCommonJs = createRequire(import.meta.url);
/** @type {{
 *   createAbsoluteDeadline: (timeoutMs: number, label: string) => ProbeDeadline,
 *   bootstrapOriginBoundAccess: (origin: string, options: {
 *     fetchImpl: typeof fetch,
 *     bypassSecret?: string,
 *     expectedCommitSha: string,
 *     expectedDeploymentOrigin: string,
 *     expectedEnvironment: 'preview',
 *     maskLineWriter?: (line: string) => void,
 *     deadline: ProbeDeadline,
 *   }) => Promise<{
 *     buildInfo: { deploymentId?: string, deployedAt?: number | null },
 *     cookieHeader: string,
 *   }>,
 *   buildOriginBoundCookieRequest: (url: URL, options: { cookieHeader: string }) => {
 *     url: URL,
 *     options: RequestInit,
 *   },
 *   assertExactProbeResponse: (response: Response, requestedUrl: URL) => void,
 * }} */
const protectedOrigin = loadCommonJs(
  '../../apps/web/scripts/vercel-protected-origin.cjs'
);

const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;
const ORIGIN = /^https:\/\/jovie-[a-z0-9-]+-jovie\.vercel\.app$/;
// JOV-9959 confirmed the staging DATABASE_URL switch by this time. Older
// immutable Previews keep the runtime configuration they were deployed with.
const STAGING_DB_CUTOVER_MS = Date.parse('2026-11-29T21:30:32.177Z');

function requireProof(condition, reason) {
  if (!condition) throw new Error(reason);
}

/**
 * Reuse the release controller's authenticated staging receipts. A moving
 * staging alias must neither select a different app build nor invalidate an
 * earlier exact-SHA deployment that is still available for certification.
 */
export function resolveCertificationPreview({
  repository,
  expectedSha,
  api,
  readArtifact,
}) {
  requireProof(
    repository === 'JovieInc/Jovie' && SHA.test(expectedSha ?? ''),
    'Certification Preview requires the exact release SHA and repository.'
  );
  const name = `staging-deployment-${expectedSha}`;
  const listing = completeRunListing(
    api,
    `repos/${repository}/actions/artifacts?name=${name}&per_page=100`,
    'artifacts',
    'Incomplete certification Preview artifact listing.'
  );
  // Each candidate is authenticated independently. Prefer the newest staged
  // deployment of this exact SHA, never a deployment of a newer commit.
  const candidates = listing.artifacts
    .filter(artifact => artifact.name === name && artifact.expired === false)
    .sort((left, right) => right.id - left.id);
  for (const artifact of candidates) {
    const receipt = readArtifact(
      artifact.id,
      'staging-deployment-receipt.json'
    );
    requireProof(
      receipt?.repository === repository &&
        receipt.sha === expectedSha &&
        String(artifact.workflow_run?.id) === receipt.controllerRunId &&
        DEPLOYMENT.test(receipt.deploymentId ?? '') &&
        ORIGIN.test(receipt.deploymentUrl ?? ''),
      'Certification Preview artifact identity mismatch.'
    );
    const producer = api(
      `repos/${repository}/actions/runs/${receipt.controllerRunId}`
    );
    requireProof(
      producer?.id === Number(receipt.controllerRunId) &&
        artifact.workflow_run?.head_sha === producer.head_sha &&
        producer.repository?.full_name === repository &&
        producer.head_repository?.full_name === repository &&
        producer.path === '.github/workflows/staging-controller.yml' &&
        producer.event === 'workflow_run' &&
        producer.head_branch === 'main',
      'Certification Preview producer identity mismatch.'
    );
    if (producer.status !== 'completed' || producer.conclusion !== 'success')
      continue;
    const source = resolveStagingReleaseSource({
      repository,
      trigger: producer,
      api,
      readArtifact,
    });
    requireProof(
      source.sha === expectedSha &&
        source.outcome === 'deployed' &&
        source.eligible === true &&
        source.stagingArtifactId === String(artifact.id),
      'Certification Preview does not match the completed staging release.'
    );
    return {
      appSha: expectedSha,
      deploymentId: receipt.deploymentId,
      origin: receipt.deploymentUrl,
      stagingArtifactId: String(artifact.id),
    };
  }
  throw new Error(
    'No authenticated staging Preview exists for the release SHA.'
  );
}

/**
 * @template {{ appSha: string, deploymentId: string, origin: string }} Target
 * @param {{
 *   target: Target,
 *   testPrice: string,
 *   bypassSecret?: string,
 *   fetchImpl?: typeof fetch,
 *   maskLineWriter?: (line: string) => void,
 * }} options
 */
export async function verifyCertificationPreview({
  target,
  testPrice,
  bypassSecret,
  fetchImpl = globalThis.fetch,
  maskLineWriter,
}) {
  requireProof(
    SHA.test(target?.appSha ?? '') &&
      DEPLOYMENT.test(target?.deploymentId ?? '') &&
      ORIGIN.test(target?.origin ?? '') &&
      /^price_[A-Za-z0-9]+$/.test(testPrice ?? ''),
    'Certification Preview target or TEST price is malformed.'
  );
  const deadline = protectedOrigin.createAbsoluteDeadline(
    90_000,
    'Certification Preview TEST surface'
  );
  try {
    const access = await protectedOrigin.bootstrapOriginBoundAccess(
      target.origin,
      {
        fetchImpl,
        bypassSecret,
        expectedCommitSha: target.appSha,
        expectedDeploymentOrigin: target.origin,
        expectedEnvironment: 'preview',
        maskLineWriter,
        deadline,
      }
    );
    requireProof(
      access.buildInfo.deploymentId === target.deploymentId,
      'Certification Preview served a different deployment.'
    );
    const deployedAt = access.buildInfo.deployedAt;
    requireProof(
      typeof deployedAt === 'number' &&
        Number.isSafeInteger(deployedAt) &&
        deployedAt >= STAGING_DB_CUTOVER_MS,
      'Certification Preview predates the staging database cutover or has no verified build stamp (JOV-9959).'
    );
    const get = async path => {
      const request = protectedOrigin.buildOriginBoundCookieRequest(
        new URL(path, target.origin),
        { cookieHeader: access.cookieHeader }
      );
      const response = await deadline.run(() =>
        fetchImpl(request.url, { ...request.options, signal: deadline.signal })
      );
      protectedOrigin.assertExactProbeResponse(response, request.url);
      requireProof(
        response.status === 200,
        'Preview TEST surface unavailable.'
      );
      return deadline.run(() => response.text());
    };
    const html = await get('/');
    const paths = [
      ...new Set(
        [...html.matchAll(/\/_next\/static\/[^"']+\.js/g)].map(
          match => match[0]
        )
      ),
    ].slice(0, 60);
    const modes = new Set();
    for (const path of paths) {
      const body = await get(path);
      if (body.includes('pk_test_')) modes.add('test');
      if (body.includes('pk_live_')) modes.add('live');
    }
    requireProof(
      modes.has('test') && !modes.has('live'),
      'Certification Preview is not a pk_test-only surface.'
    );
    const options = JSON.parse(await get('/api/stripe/pricing-options'));
    requireProof(
      Array.isArray(options.pricingOptions) &&
        options.pricingOptions.some(option => option.priceId === testPrice),
      'Certification Preview does not offer the approved TEST price.'
    );
    return target;
  } finally {
    deadline.dispose();
  }
}

/** Cached, retried GitHub reads that never extract artifact contents. */
export function withGithubEvidence(env, use) {
  const directory = mkdtempSync(
    join(env.RUNNER_TEMP || tmpdir(), 'cert-preview-')
  );
  const responses = new Map();
  const artifacts = new Map();
  const execute = (args, encoding = 'utf8') =>
    command(args, {
      env,
      encoding,
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
    });
  try {
    return use({
      api: route => {
        if (!responses.has(route))
          responses.set(route, JSON.parse(execute(['gh', 'api', route])));
        return responses.get(route);
      },
      readArtifact: (id, name) => {
        const key = `${id}/${name}`;
        if (!artifacts.has(key)) {
          const zip = join(directory, `${id}.zip`);
          writeFileSync(
            zip,
            execute(
              [
                'gh',
                'api',
                `repos/${env.GITHUB_REPOSITORY}/actions/artifacts/${id}/zip`,
              ],
              'buffer'
            )
          );
          artifacts.set(key, JSON.parse(execute(['unzip', '-p', zip, name])));
        }
        return artifacts.get(key);
      },
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export async function runCertificationPreview(env = process.env) {
  const target = withGithubEvidence(env, github =>
    resolveCertificationPreview({
      repository: env.GITHUB_REPOSITORY,
      expectedSha: env.EXPECTED_COMMIT_SHA,
      ...github,
    })
  );
  await verifyCertificationPreview({
    target,
    // The secret may still name a retired list price; the build charges its
    // successor, so follow the same map the build does.
    testPrice: resolveCurrentProPriceId(
      env.STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY
    ),
    bypassSecret: env.VERCEL_AUTOMATION_BYPASS_SECRET,
    maskLineWriter: line => console.log(line),
  });
  appendFileSync(
    env.GITHUB_OUTPUT,
    `origin=${target.origin}\ndeployment_id=${target.deploymentId}\napp_sha=${target.appSha}\nstaging_artifact_id=${target.stagingArtifactId}\n`
  );
  console.log(
    `Verified same-build Preview ${target.deploymentId} at ${target.appSha}.`
  );
  return target;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCertificationPreview().catch(error => {
    console.error(
      `::error::${error instanceof Error ? error.message : 'Preview resolution failed.'}`
    );
    process.exitCode = 1;
  });
}

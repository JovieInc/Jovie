import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REVISION = /^v[1-9][0-9]{12}$/;
const PROVIDER_CLI = fileURLToPath(
  new URL('../../packages/api-client/cli.ts', import.meta.url)
);
// api-budget: github-app-core 40/hr - bounded FIFO config admission and boundary reads
// api-budget: vercel-api 4/hr - one metadata lookup per compatible rollback proposal

export function isConfigGeneration(value) {
  return typeof value === 'string' && REVISION.test(value);
}

export function readConfigState(repository, run = execFileSync) {
  try {
    const state = JSON.parse(
      run(
        process.execPath,
        [
          PROVIDER_CLI,
          'gh',
          '--priority',
          'deploy',
          '--',
          'api',
          `repos/${repository}/actions/variables/PRODUCTION_CONFIG_STATE`,
          '--jq',
          '.value',
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 30_000,
        }
      )
    );
    if (
      isConfigGeneration(state.generation) &&
      ['ready', 'rotating', 'revoked'].includes(state.mode) &&
      Object.keys(state).length === 2
    )
      return state;
  } catch {
    // Only report the metadata input name, never an invalid value.
  }
  throw new Error('PRODUCTION_CONFIG_STATE metadata is unavailable or invalid');
}

/** @param {{ reason?: string, generation?: string }} request */
export function configAdmission(state, request = {}) {
  const { reason, generation } = request;
  if (!isConfigGeneration(state?.generation)) return 'unknown-generation';
  if (reason && !['rotation', 'rebuild'].includes(reason))
    return 'invalid-request';
  if (reason && generation !== state.generation) return 'stale-request';
  if (state.mode === 'rotating') return 'rotation-in-progress';
  if (state.mode === 'revoked' && !['rotation', 'rebuild'].includes(reason))
    return 'emergency-forward-release-required';
  if (!['ready', 'revoked'].includes(state.mode)) return 'unknown-generation';
  return 'eligible';
}

export function holdsProductionAutomation(state) {
  return !isConfigGeneration(state?.generation) || state.mode !== 'ready';
}

export function assertConfigBoundary(state, generation, reason) {
  if (
    generation !== state?.generation ||
    configAdmission(state, {
      generation,
      reason,
    }) !== 'eligible'
  )
    throw new Error('Production config generation changed or is held');
}

export function assertRollbackGeneration(state, generation, previous) {
  if (
    !isConfigGeneration(generation) ||
    holdsProductionAutomation(state) ||
    state.generation !== generation ||
    previous?.meta?.jovieConfigGeneration !== generation
  )
    throw new Error(
      'No compatible rollback generation; repair forward through Production Controller'
    );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const {
      GITHUB_REPOSITORY,
      GITHUB_OUTPUT,
      CONFIG_GENERATION,
      CONFIG_REASON,
    } = process.env;
    const state = readConfigState(GITHUB_REPOSITORY);
    if (process.argv[2] === 'admit') {
      const decision = configAdmission(state, {
        reason: CONFIG_REASON,
        generation: CONFIG_GENERATION,
      });
      console.log(`::notice::Production config admission: ${decision}`);
      if (decision === 'eligible')
        appendFileSync(GITHUB_OUTPUT, `generation=${state.generation}\n`);
    } else {
      assertConfigBoundary(state, CONFIG_GENERATION, CONFIG_REASON);
      if (process.env.CONFIG_CHECK_ROLLBACK === 'true') {
        const id = process.env.ROLLBACK_DEPLOYMENT_ID;
        if (!/^dpl_[A-Za-z0-9]+$/.test(id))
          throw new Error('Invalid rollback deployment identity');
        const { VERCEL_TOKEN, VERCEL_ORG_ID, VERCEL_PROJECT_ID } = process.env;
        if (!VERCEL_TOKEN || !VERCEL_ORG_ID || !VERCEL_PROJECT_ID)
          throw new Error(
            'Rollback deployment metadata inputs are unavailable'
          );
        const { createApiClient } = await import(
          '../../packages/api-client/client.ts'
        );
        const { providerSpec } = await import(
          '../../packages/api-client/contract.ts'
        );
        const vercel = createApiClient({
          provider: 'vercel',
          credential: 'production-controller',
          authorize: headers =>
            headers.set('Authorization', `Bearer ${VERCEL_TOKEN}`),
        });
        /** @type {{id?: string, projectId?: string, target?: string, readyState?: string, meta?: {jovieConfigGeneration?: string}} | undefined} */
        let record;
        try {
          const host = providerSpec('vercel').hosts[0];
          const response = await vercel.request({
            url: `https://${host}/v13/deployments/${id}?teamId=${encodeURIComponent(VERCEL_ORG_ID)}`,
            conditional: false,
            priority: 'deploy',
            maxWaitMs: 15_000,
          });
          if (response.status === 200) record = response.json();
        } catch {
          // Provider bodies are not part of a rollback admission diagnostic.
        }
        if (!record)
          throw new Error('Rollback deployment metadata is unavailable');
        if (
          record.id !== id ||
          record.projectId !== VERCEL_PROJECT_ID ||
          record.target !== 'production' ||
          record.readyState !== 'READY'
        )
          throw new Error('Rollback deployment identity is unverified');
        assertRollbackGeneration(
          readConfigState(GITHUB_REPOSITORY),
          CONFIG_GENERATION,
          record
        );
      }
    }
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}

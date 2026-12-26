/**
 * Single source of truth for the E2E full browser matrix (e2e-full-matrix.yml).
 * Sharded wall-time budget: each matrix cell should finish setup + tests under
 * SHARD_WALL_BUDGET_MINUTES. Job timeouts are hard caps, not the fix for overload.
 */

export const E2E_MATRIX_BROWSER_PROJECTS = ['chromium', 'firefox'];

/** Spec shards per browser project (total matrix cells = browsers × shards). */
export const E2E_MATRIX_SHARD_COUNT = 8;

export const E2E_MATRIX_SHARD_INDICES = Array.from(
  { length: E2E_MATRIX_SHARD_COUNT },
  (_, index) => index + 1
);

/** Target per-shard wall budget (tests only; setup is extra). */
export const E2E_MATRIX_SHARD_WALL_BUDGET_MINUTES = 15;

/** GitHub Actions job timeout — must not exceed ~2× shard budget + setup slack. */
export const E2E_MATRIX_JOB_TIMEOUT_MINUTES = 25;

/** Playwright test step timeout inside the job. */
export const E2E_MATRIX_TEST_STEP_TIMEOUT_MINUTES = 18;

/** GNU timeout around the guarded playwright invocation (minutes). */
export const E2E_MATRIX_HARD_KILL_MINUTES = 14;

/** Playwright --global-timeout (milliseconds). */
export const E2E_MATRIX_PLAYWRIGHT_GLOBAL_TIMEOUT_MS = 12 * 60 * 1000;

export const E2E_MATRIX_MAX_PARALLEL = 8;

/** CI retries on the nightly full matrix (ledger default stays 2 for merge-queue lanes). */
export const E2E_MATRIX_CI_RETRIES = 1;

export const E2E_MATRIX_WORKFLOW_PATH = '.github/workflows/e2e-full-matrix.yml';

export function e2eMatrixShardArg(shardIndex) {
  return `--shard=${shardIndex}/${E2E_MATRIX_SHARD_COUNT}`;
}

// Both daily jobs run this from apps/web as the kit's child. The app's
// createGateway client uses the Helicone override for a custom gateway URL.
// The SDK speaks the native /v4/ai protocol, not OpenAI's /v1 protocol.
if (import.meta.main) {
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const { env } = process;
  const gateway = new URL(env.AI_GATEWAY_BASE_URL ?? '');
  if (
    env.NODE_ENV !== 'test' ||
    env.VERCEL !== undefined ||
    env.JOVIE_EMULATE !== '1' ||
    !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/v1$/.test(gateway.href) ||
    !env.AI_GATEWAY_API_KEY?.startsWith('emulate_')
  ) {
    throw new Error('Daily tests require a local AI emulator');
  }
  env.HELICONE_GATEWAY_BASE_URL = gateway.origin + '/v4/ai';

  if (process.argv[2] === 'dev') {
    await import('../../apps/web/scripts/dev-fast.mjs');
  } else if (process.argv[2] === 'standalone') {
    // Next's generated production entry forces NODE_ENV=production, where
    // emulation is forbidden. Serve the same traced build in the test runtime.
    const dir = resolve('.next/standalone/apps/web');
    const require = createRequire(resolve(dir, 'server.js'));
    const { config } = require('./.next/required-server-files.json');
    process.chdir(dir);
    env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config);
    const { startServer } = require('next/dist/server/lib/start-server');
    await startServer({
      dir,
      isDev: false,
      hostname: '127.0.0.1',
      port: 3100,
      allowRetry: false,
    });
  } else {
    throw new Error('Expected dev or standalone');
  }
}

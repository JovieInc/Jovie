/**
 * Storybook Surface Matrix runner shared by merge_group and source PR parity.
 *
 * Parity contract (.github/merge-queue-parity.json): both sides invoke
 * `node scripts/ci/storybook-surface-matrix.mjs` with STORYBOOK_SHARD set.
 */
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Playwright storybook specs exercised on the combined head (keep in sync with ci.yml). */
export const STORYBOOK_MATRIX_SPECS = Object.freeze([
  'tests/e2e/storybook-agent-status.spec.ts',
  'tests/e2e/storybook-chat-composer-streaming.spec.ts',
  'tests/e2e/storybook-destructive-button.spec.ts',
  'tests/e2e/storybook-download-visual.spec.ts',
  'tests/e2e/storybook-elevation.spec.ts',
  'tests/e2e/storybook-input.spec.ts',
  'tests/e2e/storybook-status-copy.spec.ts',
  'tests/e2e/storybook-marketing-faq.spec.ts',
  'tests/e2e/storybook-marketing-h1.spec.ts',
  'tests/e2e/storybook-skeleton.spec.ts',
  'tests/e2e/storybook-separator.spec.ts',
  'tests/e2e/storybook-scoped-theme.spec.ts',
  'tests/e2e/storybook-sheet.spec.ts',
  'tests/e2e/storybook-overlay-collisions.spec.ts',
  'tests/e2e/storybook-profile-claim-name.spec.ts',
  'tests/e2e/storybook-spotify-connect.spec.ts',
  'tests/e2e/storybook-ovie-privacy-boundary.spec.ts',
  'tests/e2e/storybook-onboarding-dsp-strip-clearance.spec.ts',
  'tests/e2e/storybook-onboarding-recovery.spec.ts',
  'tests/e2e/storybook-task-row-geometry.spec.ts',
  'tests/e2e/storybook-desktop-update-modal.spec.ts',
  'tests/e2e/storybook-desktop-update-control.spec.ts',
  'tests/e2e/storybook-dsp-details.spec.ts',
  'tests/e2e/storybook-smart-link-reachability.spec.ts',
]);

const EXTENSION_AND_INGEST =
  'pnpm --filter @jovie/extension typecheck && pnpm --filter @jovie/extension test && pnpm --filter @jovie/extension build && pnpm --filter @jovie/observability-ingest typecheck && pnpm --filter @jovie/observability-ingest test && pnpm --filter @jovie/canary-otp typecheck && pnpm --filter @jovie/canary-otp test && pnpm --filter @jovie/mesh-hub typecheck && pnpm --filter @jovie/mesh-hub test && node --experimental-strip-types --test workers/prod-liveness/src/index.test.mjs workers/cron-hub/src/index.test.mjs';

function shell(cmd, options = {}) {
  const result = spawnSync(cmd, {
    shell: true,
    stdio: 'inherit',
    ...options,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function waitForStorybook(maxAttempts = 150) {
  const pid = process.env.STORYBOOK_PID;
  if (!pid) {
    console.error(
      '::error::Storybook dev server was not started (STORYBOOK_PID missing)'
    );
    process.exit(1);
  }
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const alive = spawnSync('kill', ['-0', pid], { stdio: 'ignore' });
    if (alive.status !== 0) {
      console.error('::error::Storybook dev server died');
      process.exit(1);
    }
    const ready = spawnSync(
      'curl',
      ['-sf', 'http://localhost:6006/iframe.html'],
      {
        stdio: 'ignore',
      }
    );
    if (ready.status === 0) return;
    spawnSync('sleep', ['2']);
  }
  console.error('::error::Storybook dev server failed to start within 300s');
  process.exit(1);
}

function runExtensionAndIngest() {
  shell(EXTENSION_AND_INGEST, {
    cwd: process.env.GITHUB_WORKSPACE || process.cwd(),
  });
}

function runPlaywrightShard(shardLabel) {
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const webRoot = `${workspace}/apps/web`;
  const specs = STORYBOOK_MATRIX_SPECS.join(' ');
  let shardArg;
  if (shardLabel === 'pr-twin') {
    shardArg = '--workers=4';
  } else if (shardLabel === 'certification') {
    shell(
      `node "${workspace}/scripts/component-merge-group-storybook-cert.mjs"`,
      {
        cwd: webRoot,
      }
    );
    return;
  } else {
    shardArg = `--workers=2 --shard="${shardLabel}/6"`;
  }
  const guard = `${workspace}/.github/scripts/guard-playwright-artifacts.mjs`;
  shell(
    `node "${guard}" --run -- pnpm exec playwright test ${specs} --config=playwright.config.storybook.ts --project=chromium --reporter=line ${shardArg}`,
    { cwd: webRoot }
  );
}

export function runStorybookSurfaceMatrix({
  shard = process.env.STORYBOOK_SHARD,
} = {}) {
  if (!shard) {
    console.error('::error::STORYBOOK_SHARD is required');
    process.exit(1);
  }
  if (shard === 'pr-twin' || String(shard) === '1') {
    runExtensionAndIngest();
  }
  if (shard === 'certification') {
    waitForStorybook();
    runPlaywrightShard('certification');
    return;
  }
  waitForStorybook();
  runPlaywrightShard(String(shard));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  runStorybookSurfaceMatrix();
}

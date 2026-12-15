import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { STORYBOOK_MATRIX_SPECS } from '../../ci/storybook-surface-matrix.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
/** @typedef {{name?: string, run?: string, 'continue-on-error'?: boolean, env?: Record<string, string>}} Step */
const workflow =
  /** @type {{jobs: Record<string, {strategy: {matrix: {shard: string}, 'fail-fast': boolean}, steps: Step[], 'continue-on-error'?: boolean}>}} */ (
    load(readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8'))
  );
const job = workflow.jobs['ci-storybook-surfaces'];
const matrixStep = job.steps.find(
  step => step.name === 'Run surface elevation matrix (Storybook)'
);

function matrixFor(eventName) {
  const expression = job.strategy.matrix.shard.replace(
    /^\$\{\{\s*|\s*\}\}$/g,
    ''
  );
  return runInNewContext(expression, {
    github: { event_name: eventName },
    fromJSON: JSON.parse,
  });
}

function runMatrixMember(shard, exitCode = 0) {
  const temp = mkdtempSync(join(tmpdir(), 'storybook-matrix-'));
  const bin = join(temp, 'bin');
  mkdirSync(bin);
  const realNode = process.execPath;
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\nexit 0\n');
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit 0\n');
  writeFileSync(
    join(bin, 'node'),
    `#!/bin/sh
case "$1" in
  *storybook-surface-matrix.mjs)
    export PATH="${bin}${delimiter}$PATH"
    exec "${realNode}" "$@"
    ;;
esac
printf "CALL:%s\\n" "$*"
exit "$CHILD_EXIT"
`
  );
  chmodSync(join(bin, 'curl'), 0o755);
  chmodSync(join(bin, 'pnpm'), 0o755);
  chmodSync(join(bin, 'node'), 0o755);
  try {
    return spawnSync(
      '/bin/bash',
      [
        '-c',
        `sleep 60 </dev/null >/dev/null 2>&1 &\nexport STORYBOOK_PID=$!\n${matrixStep.run}`,
      ],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          ...process.env,
          PATH: `${bin}${delimiter}${process.env.PATH || ''}`,
          RUNNER_TEMP: temp,
          GITHUB_WORKSPACE: repoRoot,
          STORYBOOK_SHARD: String(shard),
          CHILD_EXIT: String(exitCode),
        },
      }
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const STORYBOOK_SURFACE_MATRIX_SOURCE = readFileSync(
  join(repoRoot, 'scripts/ci/storybook-surface-matrix.mjs'),
  'utf8'
);
const SOURCE_VALIDATION_WORKFLOW = readFileSync(
  join(repoRoot, '.github/workflows/source-validation.yml'),
  'utf8'
);

describe('shared Storybook surface matrix runner', () => {
  it('runs extension, ingest, and Worker checks from the matrix script', () => {
    for (const check of [
      '@jovie/extension typecheck',
      '@jovie/extension test',
      '@jovie/extension build',
      '@jovie/observability-ingest typecheck',
      '@jovie/observability-ingest test',
    ]) {
      expect(STORYBOOK_SURFACE_MATRIX_SOURCE).toContain(
        `pnpm --filter ${check}`
      );
    }
  });

  it('invokes the matrix runner from MQ CI and PR source validation', () => {
    expect(
      readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8')
    ).toContain('node scripts/ci/storybook-surface-matrix.mjs');
    expect(SOURCE_VALIDATION_WORKFLOW).toContain(
      'node scripts/ci/storybook-surface-matrix.mjs'
    );
  });

  it('runs certification before geometry Playwright inside the matrix runner', () => {
    const certification = STORYBOOK_SURFACE_MATRIX_SOURCE.indexOf(
      'component-merge-group-storybook-cert.mjs'
    );
    const geometry = STORYBOOK_SURFACE_MATRIX_SOURCE.indexOf(
      'pnpm exec playwright test',
      certification
    );
    expect(STORYBOOK_SURFACE_MATRIX_SOURCE).not.toContain(
      'component-merge-group-storybook-cert.mjs" || true'
    );
    expect(certification).toBeGreaterThanOrEqual(0);
    expect(geometry).toBeGreaterThan(certification);
  });
});

describe('combined-head Storybook certification deduplication', () => {
  it('keeps exactly the pre-shard browser spec union', () => {
    expect(matrixStep.run).toContain(
      'node scripts/ci/storybook-surface-matrix.mjs'
    );
    expect([...STORYBOOK_MATRIX_SPECS]).toEqual([
      'tests/e2e/storybook-agent-status.spec.ts',
      'tests/e2e/storybook-chat-composer-streaming.spec.ts',
      'tests/e2e/storybook-chat-composer-typing.spec.ts',
      'tests/e2e/storybook-destructive-button.spec.ts',
      'tests/e2e/storybook-download-visual.spec.ts',
      'tests/e2e/storybook-elevation.spec.ts',
      'tests/e2e/storybook-flat-sidebar.spec.ts',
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
    expect(
      readFileSync(
        join(repoRoot, 'apps/web/playwright.config.storybook.ts'),
        'utf8'
      )
    ).toContain('fullyParallel: true');
  });

  it('runs one certification beside all six browser shards only on merge groups', () => {
    expect(matrixFor('merge_group')).toEqual([
      1,
      2,
      3,
      4,
      5,
      6,
      'certification',
    ]);
    expect(matrixFor('push')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(matrixFor('workflow_dispatch')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(matrixStep.env.STORYBOOK_SHARD).toBe('${{ matrix.shard }}');
    expect(job['continue-on-error']).not.toBe(true);
    expect(matrixStep['continue-on-error']).not.toBe(true);
    expect(job.strategy['fail-fast']).toBe(true);
  });

  it('executes the unchanged certification once without replaying browser tests', () => {
    const result = runMatrixMember('certification');
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    const calls = result.stdout
      .split('\n')
      .filter(line => line.startsWith('CALL:'));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(
      '/scripts/component-merge-group-storybook-cert.mjs'
    );
    expect(result.stdout).not.toContain('playwright test');
  }, 40_000);

  it.each([1, 2, 3, 4, 5, 6])(
    'keeps the complete browser spec list in shard %s without repeating certification',
    shard => {
      const result = runMatrixMember(shard);
      expect(result.error).toBeUndefined();
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).not.toContain(
        'component-merge-group-storybook-cert.mjs'
      );
      expect(result.stdout).toContain(
        '/.github/scripts/guard-playwright-artifacts.mjs --run -- pnpm exec playwright test'
      );
      expect(
        result.stdout.match(/tests\/e2e\/storybook-[\w-]+\.spec\.ts/g)
      ).toHaveLength(26);
      expect(result.stdout).toContain(
        'tests/e2e/storybook-status-copy.spec.ts'
      );
      expect(
        result.stdout.match(/tests\/e2e\/storybook-scoped-theme\.spec\.ts/g)
      ).toHaveLength(1);
      expect(result.stdout).toContain(`--workers=2 --shard=${shard}/6`);
    },
    40_000
  );

  it.each(['certification', 1, 2, 3, 4, 5, 6])(
    'propagates failure from matrix member %s',
    shard => {
      const result = runMatrixMember(shard, 23);
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(23);
    },
    40_000
  );
});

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

const browserSpecs =
  matrixStep.run.match(/tests\/e2e\/storybook-[\w-]+\.spec\.ts/g) ?? [];

const BROWSER_SHARDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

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
  const root = mkdtempSync(join(tmpdir(), 'storybook-matrix-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  mkdirSync(join(root, 'apps/web'), { recursive: true });
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\nexit 0\n');
  writeFileSync(
    join(bin, 'node'),
    '#!/bin/sh\nprintf "CALL:%s\\n" "$*"\nexit "$CHILD_EXIT"\n'
  );
  chmodSync(join(bin, 'curl'), 0o755);
  chmodSync(join(bin, 'node'), 0o755);
  try {
    return spawnSync(
      '/bin/bash',
      [
        '-c',
        `sleep 60 </dev/null >/dev/null 2>&1 &\nexport STORYBOOK_PID=$!\n${matrixStep.run}`,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          ...process.env,
          PATH: `${bin}${delimiter}${process.env.PATH || ''}`,
          RUNNER_TEMP: root,
          GITHUB_WORKSPACE: root,
          STORYBOOK_SHARD: String(shard),
          CHILD_EXIT: String(exitCode),
        },
      }
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('combined-head Storybook certification deduplication', () => {
  it('keeps exactly the pre-shard browser spec union', () => {
    expect(new Set(browserSpecs).size).toBe(browserSpecs.length);
    expect(browserSpecs).toEqual([
      'tests/e2e/storybook-agent-status.spec.ts',
      'tests/e2e/storybook-chat-composer-streaming.spec.ts',
      'tests/e2e/storybook-chat-composer-typing.spec.ts',
      'tests/e2e/storybook-chat-film.spec.ts',
      'tests/e2e/storybook-destructive-button.spec.ts',
      'tests/e2e/storybook-download-visual.spec.ts',
      'tests/e2e/storybook-elevation.spec.ts',
      'tests/e2e/storybook-flat-sidebar.spec.ts',
      'tests/e2e/storybook-input.spec.ts',
      'tests/e2e/storybook-menu-geometry.spec.ts',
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
      'tests/e2e/storybook-onboarding-recovery.spec.ts',
      'tests/e2e/storybook-task-row-geometry.spec.ts',
      'tests/e2e/storybook-desktop-update-modal.spec.ts',
      'tests/e2e/storybook-desktop-update-control.spec.ts',
      'tests/e2e/storybook-dsp-details.spec.ts',
      'tests/e2e/storybook-smart-link-reachability.spec.ts',
      'tests/e2e/storybook-teleprompter-dock.spec.ts',
      'tests/e2e/storybook-rendered-rules.spec.ts',
      'tests/e2e/storybook-onboarding-security-check.spec.ts',
      'tests/e2e/storybook-auth-targets.spec.ts',
      'tests/e2e/storybook-account-surface.spec.ts',
      'tests/e2e/storybook-home-survey-scroll.spec.ts',
      'tests/e2e/storybook-account-menu-placement.spec.ts',
      'tests/e2e/storybook-adaptive-task.spec.ts',
      'tests/e2e/storybook-anchored-rail-icons.spec.ts',
      'tests/e2e/storybook-button-morph.spec.ts',
      'tests/e2e/storybook-canonical-sidebar.spec.ts',
      'tests/e2e/storybook-chat-tooltip-rail.spec.ts',
      'tests/e2e/storybook-control-height.spec.ts',
      'tests/e2e/storybook-dsp-admission.spec.ts',
      'tests/e2e/storybook-entity-identity.spec.ts',
      'tests/e2e/storybook-filter-focus.spec.ts',
      'tests/e2e/storybook-icon-metrics.spec.ts',
      'tests/e2e/storybook-kbd-motion.spec.ts',
      'tests/e2e/storybook-lead-scout.spec.ts',
      'tests/e2e/storybook-library-density.spec.ts',
      'tests/e2e/storybook-marketing-phone-gallery.spec.ts',
      'tests/e2e/storybook-mobile-shell-swipe.spec.ts',
      'tests/e2e/storybook-outbound-rail-readiness.spec.ts',
      'tests/e2e/storybook-ovie-inbox.spec.ts',
      'tests/e2e/storybook-pen-chat-row.spec.ts',
      'tests/e2e/storybook-player-continuity.spec.ts',
      'tests/e2e/storybook-presence-removal.spec.ts',
      'tests/e2e/storybook-presence-workspace.spec.ts',
      'tests/e2e/storybook-profile-portrait-caption.spec.ts',
      'tests/e2e/storybook-profiles-menu-overlap.spec.ts',
      'tests/e2e/storybook-public-playlist-cta-token-parity.spec.ts',
      'tests/e2e/storybook-release-calendar.spec.ts',
      'tests/e2e/storybook-right-rail-push.spec.ts',
      'tests/e2e/storybook-scoped-actions.spec.ts',
      'tests/e2e/storybook-sentry-config.spec.ts',
      'tests/e2e/storybook-settings-footer.spec.ts',
      'tests/e2e/storybook-shell-parity.spec.ts',
      'tests/e2e/storybook-sidebar-column.spec.ts',
      'tests/e2e/storybook-sidebar-dock-card.spec.ts',
      'tests/e2e/storybook-sidebar-dock.spec.ts',
      'tests/e2e/storybook-sidebar-history.spec.ts',
      'tests/e2e/storybook-sidebar-navigation.spec.ts',
      'tests/e2e/storybook-sidebar-shortcut-reveal.spec.ts',
      'tests/e2e/storybook-tour-date-recovery.spec.ts',
      'tests/e2e/storybook-whats-new.spec.ts',
      'tests/e2e/storybook-work-inspector-actions.spec.ts',
    ]);
    expect(
      readFileSync(
        join(repoRoot, 'apps/web/playwright.config.storybook.ts'),
        'utf8'
      )
    ).toContain('fullyParallel: true');
  });

  it('runs one certification beside all ten browser shards only on merge groups', () => {
    expect(matrixFor('merge_group')).toEqual([
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
      9,
      10,
      'certification',
    ]);
    expect(matrixFor('push')).toEqual(BROWSER_SHARDS);
    expect(matrixFor('workflow_dispatch')).toEqual(BROWSER_SHARDS);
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

  it.each(BROWSER_SHARDS)(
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
      ).toEqual(browserSpecs);
      expect(result.stdout).toContain(
        'tests/e2e/storybook-status-copy.spec.ts'
      );
      expect(
        result.stdout.match(/tests\/e2e\/storybook-scoped-theme\.spec\.ts/g)
      ).toHaveLength(1);
      expect(result.stdout).toContain(
        `--workers=2 --shard=${shard}/${BROWSER_SHARDS.length}`
      );
    },
    40_000
  );

  it.each(['certification', ...BROWSER_SHARDS])(
    'propagates failure from matrix member %s',
    shard => {
      const result = runMatrixMember(shard, 23);
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(23);
    },
    40_000
  );
});

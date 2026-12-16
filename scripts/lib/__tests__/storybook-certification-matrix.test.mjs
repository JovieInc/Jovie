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
import { describe, expect, it, vi } from 'vitest';
import {
  renderSurface,
  shardCases,
  surfaceMatrix,
} from '../../ci/storybook-surface-matrix.mjs';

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
    expect(
      matrixStep.run.match(/tests\/e2e\/storybook-[\w-]+\.spec\.ts/g)
    ).toEqual([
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
      expect(
        result.stdout.match(/scripts\/ci\/storybook-surface-matrix\.mjs/g)
      ).toHaveLength(1);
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

const source = 'apps/web/components/Avatar.tsx';
const entries = Object.fromEntries(
  ['docs', 'compact', 'default'].map(name => {
    const id = `avatar--${name}`;
    return [
      id,
      {
        id,
        type: name === 'docs' ? 'docs' : 'story',
        importPath: './components/Avatar.stories.tsx',
      },
    ];
  })
);

describe('certified Storybook surfaces', () => {
  it('joins co-located components and screens to a single default render', () => {
    const screen = {
      id: 'web.profile',
      platform: 'web',
      sources: ['apps/web/app/profile/', source],
    };
    expect(
      surfaceMatrix(
        entries,
        [source, source],
        [screen, { ...screen, excluded: true }, { ...screen, platform: 'ios' }]
      )
    ).toEqual({
      cases: [{ id: 'avatar--default', surfaces: [source, screen.id] }],
      unbound: [],
    });
  });

  it('uses existing consumer fixtures and reports unresolved sources instead of counting docs', () => {
    const route = path =>
      path === 'app/page.tsx'
        ? '/iframe.html?id=avatar--compact&viewMode=story'
        : undefined;
    expect(
      surfaceMatrix(
        entries,
        ['missing.tsx'],
        [{ id: 'web.home', platform: 'web', sources: ['app/'] }],
        route
      )
    ).toEqual({
      cases: [{ id: 'avatar--compact', surfaces: ['web.home'] }],
      unbound: ['missing.tsx'],
    });
    expect(() =>
      surfaceMatrix(
        entries,
        [source],
        [],
        () => '/iframe.html?id=avatar--docs&viewMode=story'
      )
    ).toThrow('missing Storybook story');
  });

  it('partitions uneven inventories exactly once and rejects empty or invalid shards', () => {
    const cases = Array.from({ length: 137 }, (_, i) => i);
    const shards = Array.from({ length: 6 }, (_, i) =>
      shardCases(cases, i + 1, 6)
    );
    expect(shards.flat().sort((a, b) => a - b)).toEqual(cases);
    for (const shard of [0, 7, NaN, 1.5])
      expect(() => shardCases(cases, shard, 6)).toThrow();
    expect(() => shardCases([], 1, 6)).toThrow();
  });

  it('isolates the clock and network before navigation and propagates failed renders', async () => {
    const origin = 'http://localhost:6006';
    const page = {
      route: vi.fn(),
      routeWebSocket: vi.fn(),
      clock: { setFixedTime: vi.fn() },
      addInitScript: vi.fn(),
      goto: vi.fn(),
      waitForFunction: vi.fn(),
      evaluate: vi
        .fn()
        .mockRejectedValue(new Error('missing DashboardDataProvider')),
      close: vi.fn(),
    };
    const newPage = vi.fn().mockResolvedValue(page);
    await expect(
      renderSurface({ newPage }, origin, 'avatar--default')
    ).rejects.toThrow('missing DashboardDataProvider');
    expect(newPage).toHaveBeenCalledWith(
      expect.objectContaining({
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      })
    );
    expect(page.clock.setFixedTime).toHaveBeenCalledBefore(page.goto);
    expect(page.route).toHaveBeenCalledBefore(page.goto);
    const [matches, handle] = page.route.mock.calls[0];
    expect(matches(new URL(`${origin}/iframe.html`))).toBe(false);
    expect(matches(new URL('https://example.org/image.png'))).toBe(true);
    const abort = vi.fn();
    await handle({ abort });
    expect(abort).toHaveBeenCalledOnce();
    expect(page.close).toHaveBeenCalledOnce();
  });
});

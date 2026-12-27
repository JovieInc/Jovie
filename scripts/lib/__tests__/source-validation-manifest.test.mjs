import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { deriveSteps, WORKFLOW_PATH } from '../../preflight.mjs';
import {
  coveredBy,
  NOT_LOCAL,
  SOURCE_VALIDATION_GUARDS,
  selectManifestGuards,
  workflowCommands,
} from '../source-validation-manifest.mjs';

const read = f =>
  readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));
const runs = deriveSteps(read(WORKFLOW_PATH))
  .map(s => s.run)
  .filter(Boolean);
const commands = workflowCommands(runs, pkg.scripts, coveredBy);

describe('Source Validation manifest parity', () => {
  it('assigns each CI guard one manifest owner before local overrides', () => {
    const ids = SOURCE_VALIDATION_GUARDS.map(guard => guard.id);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it('checks offer prose when a new billing helper has no direct guard import', () => {
    const guard = selectManifestGuards([
      'apps/web/lib/billing/price-versions.ts',
    ]).find(g => g.id === 'duplicate-literals');
    expect(guard?.command).toContain(
      'node scripts/invariants/offer-claims/check.mjs'
    );
    expect(guard?.command).toContain('node scripts/invariants/validate.mjs');
  });

  it.each([
    'apps/web/components/features/pricing/LockedPlanPrice.tsx',
    'apps/web/components/features/pricing/LockedPlanPrice.stories.tsx',
    'packages/ui/atoms/card.stories.ts',
    'packages/ui/atoms/card.states.stories.tsx',
  ])('runs the unchanged certificate gate for %s', path => {
    const guard = selectManifestGuards([path]).find(
      g => g.id === 'component-certificate'
    );
    expect(guard?.command).toBe(
      'pnpm component-certificate:gate --screens-base origin/main'
    );
    expect(guard?.covers).toContain('pnpm component-certificate:gate');
  });

  it('runs overlapping local and CI guards once, preserving the worktree-aware command', () => {
    const guards = selectManifestGuards(
      ['apps/web/app/[username]/tip/thank-you/page.tsx'],
      'release/test'
    );
    expect(new Set(guards.map(g => g.id)).size).toBe(guards.length);
    expect(guards.find(g => g.id === 'web-eslint')?.command).toBe(
      'LINT_CHANGED_WORKTREE=1 ESLINT_CHANGED_BASE=origin/release/test pnpm --filter @jovie/web run lint:eslint:changed'
    );
    expect(guards.find(g => g.id === 'dead-ends')?.command).toBe(
      'node --import tsx packages/copy/dead-ends.ts check'
    );
    expect(guards.map(g => g.id)).toEqual(
      expect.arrayContaining([
        'projected-tree-budget',
        'design-authority',
        'web-eslint',
        'stack-pattern-ratchet',
        'dead-ends',
        'design-noise',
        'route-js-budget',
      ])
    );
  });

  it('every command Source Validation runs is a manifest guard or has a NOT_LOCAL reason', () => {
    const missing = commands.filter(c => !coveredBy(c));
    expect(
      missing,
      `add to SOURCE_VALIDATION_GUARDS or NOT_LOCAL in scripts/lib/source-validation-manifest.mjs:\n${missing.join('\n')}`
    ).toEqual([]);
  });

  it('every guard still names a command that its workflow runs (no stale entries)', () => {
    const stale = [];
    for (const g of SOURCE_VALIDATION_GUARDS) {
      const text = g.workflow
        ? JSON.stringify(yamlLoad(read(`.github/workflows/${g.workflow}`)))
        : commands.join('\n') + JSON.stringify(runs);
      for (const c of g.covers)
        if (!text.includes(c)) stale.push(`${g.id}: ${c}`);
    }
    expect(stale).toEqual([]);
  });

  it('NOT_LOCAL entries carry a reason and still match a workflow command', () => {
    for (const n of NOT_LOCAL) expect(n.reason.length).toBeGreaterThan(8);
    const dead = NOT_LOCAL.filter(
      n => !commands.some(c => c.includes(n.match))
    );
    expect(dead.map(n => n.match)).toEqual([]);
  });

  it.each([
    'apps/web/components/features/profile/ClaimAttributionLink.test.tsx',
    'apps/web/app/[username]/page.tsx',
    'apps/web/hooks/useLocationSearch.ts',
    'packages/ui/atoms/button.tsx',
    'docs/design-system/cert-screens.json',
    'scripts/lib/component-certificate.mjs',
  ])('runs the screen/component certificate for %s', changedPath => {
    const guards = selectManifestGuards([changedPath], 'release-test');
    const certificates = guards.filter(g => g.id === 'component-certificate');
    expect(certificates).toHaveLength(1);
    expect(certificates[0].command).toBe(
      'pnpm component-certificate:gate --screens-base origin/release-test'
    );
    expect(certificates[0].heavy).not.toBe(true);
    expect(NOT_LOCAL.some(g => g.match === 'component-certificate:gate')).toBe(
      false
    );
  });

  it('selects path-scoped guards, including the ones that failed PR #24021', () => {
    const ids = selectManifestGuards(['.github/workflows/x.yml']).map(
      g => g.id
    );
    for (const id of [
      'wf:topology',
      'wf:control-tests',
      'wf:token-budget',
      'wf:token-scope',
    ])
      expect(ids).toContain(id);
    expect(selectManifestGuards(['README.md']).map(g => g.id)).toEqual([
      'projected-tree-budget',
    ]);
  });

  it.each([
    'apps/web/components/features/admin/waitlist-table/AdminWaitlistTableWithViews.tsx',
    'apps/web/components/example.test.tsx',
    'apps/web/components/example.stories.tsx',
    'apps/web/lib/example.ts',
  ])(
    'runs CI changed-web ESLint locally for %s, including hook dependencies',
    file => {
      const guard = selectManifestGuards([file], 'staging').find(
        entry => entry.id === 'web-eslint'
      );
      expect(guard?.command).toBe(
        'LINT_CHANGED_WORKTREE=1 ESLINT_CHANGED_BASE=origin/staging pnpm --filter @jovie/web run lint:eslint:changed'
      );
      expect(guard?.heavy).not.toBe(true);
    }
  );

  it.each([
    'apps/web/components/organisms/DesktopTitlebarSlot.tsx',
    'apps/web/components/organisms/DesktopTitlebarSlot.stories.tsx',
    'apps/web/app/app/layout.tsx',
    'packages/ui/atoms/button.tsx',
    'apps/web/components/atoms/AmountSelector.cert.json',
    'packages/ui/atoms/button.cert.json',
    'docs/design-system/cert-screens.json',
    'scripts/lib/component-certificate.mjs',
    'scripts/lib/component-cert-screens.mjs',
  ])('runs the component and screen certificate gate for %s', file => {
    const gate = selectManifestGuards([file]).find(
      guard => guard.id === 'component-certificate'
    );
    expect(gate?.command).toBe(
      'pnpm component-certificate:gate --screens-base origin/main'
    );
    expect(gate?.heavy).not.toBe(true);
  });
});

it.each([
  'apps/web/app/(home)/web.homepage.screen.json',
  'apps/ios/Jovie/Features/Chat/ios.chat.screen.json',
  'apps/desktop/src/macos-electron.hud.screen.json',
])('runs the screen registration gate for the declaration %s', file => {
  expect(
    selectManifestGuards([file]).some(
      guard => guard.id === 'screen-registration'
    )
  ).toBe(true);
});

it('hydrates the staged merge without checking out a deleted HEAD asset', () => {
  const cwd = mkdtempSync(resolve(tmpdir(), 'jovie-lfs-merge-'));
  try {
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
      ),
      GIT_LFS_SKIP_SMUDGE: '1',
    };
    /** @param {...string} args */
    const git = (...args) =>
      execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
    /** @param {string} name @param {string} contents */
    const write = (name, contents) =>
      writeFileSync(resolve(cwd, name), contents);
    git('init', '-b', 'main');
    git('config', 'user.name', 'Source Validation');
    git('config', 'user.email', 'source-validation@invalid');
    git('lfs', 'install', '--local', '--skip-smudge', '--skip-repo');
    git('remote', 'add', 'origin', cwd);
    write('.gitattributes', '*.bin filter=lfs -text\n');
    write('deleted.bin', 'deleted on main');
    write('updated.bin', 'old contents');
    git('add', '.');
    git('commit', '-m', 'initial');
    git('branch', 'pr');
    git('rm', 'deleted.bin');
    write('updated.bin', 'updated on main');
    write('added asset.bin', 'added on main');
    git('add', '.');
    git('commit', '-m', 'base assets changed');
    git('switch', 'pr');
    write('pr.txt', 'PR change');
    git('add', 'pr.txt');
    git('commit', '-m', 'pr change');
    const head = git('rev-parse', 'HEAD');
    git('merge', '--no-ff', '--no-commit', 'main');
    expect(readFileSync(resolve(cwd, 'added asset.bin'), 'utf8')).toContain(
      'version https://git-lfs.github.com/spec/v1'
    );

    const action =
      /** @type {{runs: {steps: Array<{id: string, run: string}>}}} */ (
        yamlLoad(read('.github/actions/lfs-pull/action.yml'))
      );
    const output = resolve(cwd, 'action-output');
    let actionPath = process.env.PATH;
    if (process.platform === 'darwin') {
      // The action runs on Linux; macOS chmod has no --reference.
      const bin = resolve(cwd, '.git/macos-bin');
      mkdirSync(bin);
      writeFileSync(
        resolve(bin, 'chmod'),
        '#!/bin/sh\nset -e\nmode=$(/usr/bin/stat -f %Lp "${1#--reference=}")\nexec /bin/chmod "$mode" "$2"\n',
        { mode: 0o755 }
      );
      actionPath = `${bin}:${actionPath}`;
    }
    /** @param {string} id */
    const run = (id, ref = '') => {
      const step = action.runs.steps.find(item => item.id === id);
      if (!step) throw new Error(`Missing LFS action step ${id}`);
      execFileSync('bash', ['-e', '-o', 'pipefail', '-c', step.run], {
        stdio: 'inherit',
        cwd,
        env: {
          ...env,
          PATH: actionPath,
          GITHUB_OUTPUT: output,
          RUNNER_OS: 'Linux',
          LFS_INCLUDE: '*.bin',
          LFS_TOKEN: '',
          LFS_REF: ref,
        },
      });
    };
    run('pointers');
    const outputs = readFileSync(output, 'utf8');
    const tree = git('write-tree');
    expect(outputs).toContain(`ref=${tree}\n`);
    expect(outputs).toContain('count=2\n');
    run('pull', tree);
    expect(readFileSync(output, 'utf8')).toContain('pulled=true\n');
    expect(existsSync(resolve(cwd, 'deleted.bin'))).toBe(false);
    expect(readFileSync(resolve(cwd, 'updated.bin'), 'utf8')).toBe(
      'updated on main'
    );
    expect(readFileSync(resolve(cwd, 'added asset.bin'), 'utf8')).toBe(
      'added on main'
    );
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(git('write-tree')).toBe(tree);
    expect(git('diff', '--name-only')).toBe('');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

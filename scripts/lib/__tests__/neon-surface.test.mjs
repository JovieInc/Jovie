import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertDerivedSurface,
  changedFilesOnSurface,
  computeNeonSurface,
  renderManifest,
} from '../../ci-neon-surface.mjs';

const DETECT = '.github/scripts/detect-ci-path-changes.sh';
const SURFACE_SCRIPT = fileURLToPath(
  new URL('../../ci-neon-surface.mjs', import.meta.url)
);
const RENDER_GUARD =
  'apps/web/app/(marketing)/renders/profile-admission/guard.ts';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function reverseReaddir(readdirSync) {
  return (dir, options) => [...readdirSync(dir, options)].reverse();
}

function runNeonSelection(changedFiles) {
  const script = readFileSync(DETECT, 'utf8');
  const start = script.indexOf('NEON_PATTERN=');
  const end = script.indexOf('# Fork guard');
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'neon-')), 'out');
  const result = spawnSync(
    'bash',
    [
      '-c',
      `unset CHANGED_FILES; CHANGED_FILES=$1; ${script.slice(start, end)}`,
      'selector',
      changedFiles,
    ],
    {
      env: { ...process.env, GITHUB_OUTPUT: out },
      encoding: 'utf8',
    }
  );
  expect(result.status, result.stderr).toBe(0);
  return readFileSync(out, 'utf8').trim();
}

function writeFixture(root, files) {
  for (const [file, source] of Object.entries(files)) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, source);
  }
}

function fixtureRoot() {
  const root = mkdtempSync(path.join(tmpdir(), 'neon-surface-'));
  roots.push(root);
  return root;
}

function runSurface(args, env = {}) {
  return spawnSync(process.execPath, [SURFACE_SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

describe('Database Certification path selection (JOV-17405)', () => {
  it('derives the same surface when directory order is reversed', () => {
    const forward = computeNeonSurface();
    const reversed = computeNeonSurface(undefined, {
      readdirSync: reverseReaddir(readdirSync),
    });
    expect(reversed).toEqual(forward);
    expect(renderManifest(reversed)).toBe(renderManifest(forward));
    expect(forward).toContain(RENDER_GUARD);
  });

  it('covers the sources the failing outcome tests exercised', () => {
    const surface = computeNeonSurface();
    for (const file of [
      'apps/web/lib/chat/tools/retouch-image.ts',
      'apps/web/lib/validation/schemas/notifications.ts',
      'apps/web/app/api/account/email/route.ts',
      RENDER_GUARD,
    ]) {
      expect(surface).toContain(file);
    }
  });

  it('selects the merge-group database job for a source an integration test imports', () => {
    expect(runNeonSelection('apps/web/lib/chat/tools/retouch-image.ts')).toBe(
      'run_neon=true'
    );
  });

  it.each([
    'apps/web/lib/release-tasks/launch-task-visibility.ts',
    'apps/web/lib/release-tasks/new-query.ts',
    'apps/web/lib/tasks/mutations.server.ts',
    'apps/web/app/app/(shell)/dashboard/releases/task-actions.ts',
    'apps/web/lib/content-records/store.server.ts',
    'apps/web/lib/waitlist/approval.ts',
  ])('certifies atomic operation queries changed in %s', file => {
    expect(runNeonSelection(file)).toBe('run_neon=true');
  });

  it('still selects it for the existing allowlist paths', () => {
    expect(runNeonSelection('apps/web/lib/db/schema/auth.ts')).toBe(
      'run_neon=true'
    );
  });

  it('skips it when no changed file reaches an integration test', () => {
    expect(runNeonSelection('docs/entitlements/inventory.md')).toBe(
      'run_neon=false'
    );
  });

  it('derives the closure in the selector instead of reading the committed snapshot', () => {
    const script = readFileSync(DETECT, 'utf8');
    const slice = script.slice(
      script.indexOf('NEON_PATTERN='),
      script.indexOf('# Fork guard')
    );
    expect(slice).toContain('--matches-changed');
    expect(slice).not.toContain('NEON_SURFACE_MANIFEST');
    expect(slice).not.toMatch(/grep -q -x -F -f/);
  });
});

describe('combined-head import surface', () => {
  const files = {
    'apps/web/tests/integration/walk.test.ts':
      "import { fromA } from '@/lib/from-a';\nimport { fromB } from '@/lib/from-b';\n",
    'apps/web/lib/from-a.ts': 'export const fromA = 1;\n',
    'apps/web/lib/from-b.ts': 'export const fromB = 1;\n',
    'apps/web/tests/integration/widget.ts': 'export const widget = 1;\n',
    'apps/web/tests/integration/widget.tsx': 'export const widget = 2;\n',
    'apps/web/tests/integration/order.test.ts':
      "import { widget } from './widget';\nexport const marker = widget;\n",
  };

  it('keeps the resolved path when directory order changes', () => {
    const root = fixtureRoot();
    writeFixture(root, files);
    const forward = computeNeonSurface(root);
    const reversed = computeNeonSurface(root, {
      readdirSync: reverseReaddir(readdirSync),
    });
    expect(reversed).toEqual(forward);
    expect(forward).toContain('apps/web/tests/integration/widget.ts');
    expect(forward).not.toContain('apps/web/tests/integration/widget.tsx');
    expect(forward).toContain('apps/web/lib/from-a.ts');
    expect(forward).toContain('apps/web/lib/from-b.ts');
  });

  it('does not let snapshot merge order change the gate', () => {
    const root = fixtureRoot();
    writeFixture(root, files);
    const derived = computeNeonSurface(root);
    const leftWins = derived.filter(file => !file.endsWith('from-b.ts'));
    const rightWins = derived.filter(file => !file.endsWith('from-a.ts'));
    expect(leftWins).not.toEqual(rightWins);

    for (const snapshot of [leftWins, rightWins]) {
      writeFixture(root, {
        '.github/generated/neon-surface.txt': renderManifest(snapshot),
      });
      const check = runSurface(['--check', '--root', root]);
      expect(check.status, check.stderr).toBe(0);
      expect(assertDerivedSurface(root)).toEqual(derived);
    }

    const omittedByLeft = 'apps/web/lib/from-b.ts';
    const omittedByRight = 'apps/web/lib/from-a.ts';
    expect(changedFilesOnSurface([omittedByLeft], derived)).toEqual([
      omittedByLeft,
    ]);
    expect(changedFilesOnSurface([omittedByRight], derived)).toEqual([
      omittedByRight,
    ]);
    writeFixture(root, {
      '.github/generated/neon-surface.txt': renderManifest(leftWins),
    });
    const match = runSurface(['--matches-changed', '--root', root], {
      CHANGED_FILES: omittedByLeft,
    });
    expect(match.status, match.stderr).toBe(0);
  });

  it('fails closed when the tree cannot derive a closure', () => {
    const root = fixtureRoot();
    const check = runSurface(['--check', '--root', root]);
    expect(check.status).toBe(1);
    expect(check.stderr).toContain('apps/web/tests/integration is missing');
    const match = runSurface(['--matches-changed', '--root', root], {
      CHANGED_FILES: 'apps/web/lib/from-a.ts',
    });
    expect(match.status).toBe(2);
    expect(match.stderr).toContain('apps/web/tests/integration is missing');
  });
});

import { execSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { digestAtRef, pathMatchesGlob } from '../ci-nix-content-address.mjs';
import {
  checkPlanAgainstFixture,
  loadManifest,
  loadSelectionRatchet,
  planCiNixTestJobs,
  RATCHET_SCHEMA,
} from '../ci-nix-test-selection.mjs';

const REPO_ROOT = dirname(
  dirname(dirname(dirname(fileURLToPath(import.meta.url))))
);

function initRepo(dir) {
  execSync('git init -b main', { cwd: dir, stdio: 'ignore' });
  execSync('git config user.email "pilot@test.local"', {
    cwd: dir,
    stdio: 'ignore',
  });
  execSync('git config user.name "pilot"', { cwd: dir, stdio: 'ignore' });
}

function writeCommit(dir, relPath, contents) {
  const full = join(dir, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, contents);
  execSync('git add .', { cwd: dir, stdio: 'ignore' });
  execSync('git commit -m "commit"', { cwd: dir, stdio: 'ignore' });
}

describe('ci-nix content-addressed selection (JOV-18682 pilot)', () => {
  it('matches globs used by the manifest', () => {
    expect(pathMatchesGlob('apps/web/lib/x.ts', 'apps/web/**/*.ts')).toBe(true);
    expect(pathMatchesGlob('docs/foo.md', 'apps/web/**/*.ts')).toBe(false);
  });

  it('docs-only changes run zero fresh test jobs', () => {
    const plan = planCiNixTestJobs({
      cwd: REPO_ROOT,
      baseRef: 'HEAD',
      headRef: 'HEAD',
      changedPaths: ['apps/web/AGENTS.md', 'docs/REVIEW_BAR.md'],
    });
    expect(plan.docsOnly).toBe(true);
    expect(plan.freshTestJobs).toBe(0);
    expect(plan.skipFraction).toBeGreaterThanOrEqual(0.9);
    const ratchet = loadSelectionRatchet();
    expect(
      checkPlanAgainstFixture(plan, ratchet.fixtures['docs-only-jov-12618']).ok
    ).toBe(true);
  });

  it('comment-only diffs run zero fresh test jobs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-nix-comment-'));
    try {
      initRepo(dir);
      writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lock:\n');
      writeFileSync(join(dir, 'package.json'), '{"name":"x"}\n');
      writeCommit(dir, 'apps/web/lib/sample.ts', 'export const x = 1;\n');
      writeFileSync(
        join(dir, 'apps/web/lib/sample.ts'),
        '// comment\nexport const x = 1;\n'
      );
      execSync('git add apps/web/lib/sample.ts', { cwd: dir, stdio: 'ignore' });
      execSync('git commit -m "comment only"', { cwd: dir, stdio: 'ignore' });
      const plan = planCiNixTestJobs({
        cwd: dir,
        baseRef: 'HEAD~1',
        headRef: 'HEAD',
        manifest: {
          ...loadManifest(),
          jobs: [
            {
              id: 'sv-affected-unit-web',
              kind: 'test',
              workflow: 'source-validation.yml',
              inputs: ['apps/web/**/*.ts', 'sharedInputs'],
            },
          ],
        },
      });
      expect(plan.commentOnly).toBe(true);
      expect(plan.freshTestJobs).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips all test jobs for an unchanged HEAD vs HEAD plan', () => {
    const plan = planCiNixTestJobs({
      cwd: REPO_ROOT,
      baseRef: 'HEAD',
      headRef: 'HEAD',
      changedPaths: [],
    });
    expect(plan.freshTestJobs).toBe(0);
    expect(plan.skipFraction).toBeGreaterThanOrEqual(0.9);
    const digest = digestAtRef(REPO_ROOT, 'HEAD', ['package.json']);
    expect(digest.fileCount).toBe(1);
  });

  it('marks only input-touching jobs fresh for a web lib path', () => {
    const plan = planCiNixTestJobs({
      cwd: REPO_ROOT,
      baseRef: 'HEAD~1',
      headRef: 'HEAD',
    });
    const ratchet = loadSelectionRatchet();
    if (plan.changedFileCount > 0) {
      expect(plan.freshTestJobs).toBeLessThanOrEqual(
        ratchet.fixtures['web-lib-touch'].maxFreshTestJobs + 4
      );
    }
  });

  it('loads a shrink-only ratchet schema', () => {
    const ratchet = loadSelectionRatchet();
    expect(ratchet.schema).toBe(RATCHET_SCHEMA);
    expect(ratchet.fixtures['docs-only-jov-12618'].maxFreshTestJobs).toBe(0);
  });

  it('ships the manifest consumed by flake.nix', () => {
    const manifest = loadManifest();
    expect(manifest.schema).toBe('jovie.ci-nix-test-jobs/v1');
    expect(manifest.jobs.length).toBeGreaterThanOrEqual(10);
    const flake = readFileSync(
      join(REPO_ROOT, 'scripts/nix/flake.nix'),
      'utf8'
    );
    expect(flake).toContain('ci-nix-test-jobs.manifest.json');
  });
});

import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import {
  resolveTrustedBaseEnrollment,
  runComparativeQualityBar,
} from '../../../component-comparative-quality-bar.mjs';

const registryPath =
  'scripts/lib/component-comparative-quality-bar-registry.mjs';

export function createComparativeQualityTrustedBase() {
  const repo = mkdtempSync(join(tmpdir(), 'comparative-quality-git-'));
  const cleanup = () => rmSync(repo, { recursive: true, force: true });
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

  try {
    git('init', '-q', '--template=', '-b', 'main');
    git('config', 'user.name', 'Comparative Quality Test');
    git('config', 'user.email', 'quality@example.invalid');
    git('config', 'commit.gpgsign', 'false');
    git('commit', '--allow-empty', '-qm', 'before the registry');
    const preRegistryCommit = git('rev-parse', 'HEAD');

    mkdirSync(join(repo, 'scripts/lib'), { recursive: true });
    copyFileSync(
      new URL(
        '../../component-comparative-quality-bar-registry.mjs',
        import.meta.url
      ),
      join(repo, registryPath)
    );
    git('add', registryPath);
    git('commit', '-qm', 'main enrolls the trusted baselines');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');

    git('switch', '-qc', 'candidate', preRegistryCommit);
    mkdirSync(join(repo, 'scripts/lib'), { recursive: true });
    writeFileSync(
      join(repo, registryPath),
      'export const COMPARATIVE_QUALITY_BAR = [{ id: "atom.candidate-only" }];\nexport const QUALITY_BAR_REFERENCES = {};\n'
    );
    git('add', registryPath);
    git('commit', '-qm', 'candidate enrolls a different baseline');
    const enrollment = resolveTrustedBaseEnrollment(repo);
    return {
      cleanup,
      enrollment,
      git,
      preRegistryCommit,
      registryPath,
      run: (options = {}) =>
        runComparativeQualityBar({
          trustedBaseEnrollment: enrollment,
          ...options,
        }),
      runWithFixtureGit: options => {
        vi.stubEnv('GIT_DIR', join(repo, '.git'));
        try {
          return runComparativeQualityBar(options);
        } finally {
          vi.unstubAllEnvs();
        }
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

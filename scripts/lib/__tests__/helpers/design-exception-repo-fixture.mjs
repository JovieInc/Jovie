/** Git fixture for CLI-level design-exception-registry gate runs (JOV-5447). */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DESIGN_EXCEPTION_REGISTRIES } from '../../../design-exception-registry.mjs';

const ROOT = resolve(import.meta.dirname, '../../../..');
const BIN = resolve(ROOT, 'scripts/design-exception-registry.mjs');

export function createRegistryFixture(prefix) {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  const path = relative => join(directory, relative);
  const git = args =>
    spawnSync('git', args, {
      maxBuffer: 256 * 1024 * 1024,
      cwd: directory,
      encoding: 'utf8',
    });
  const commit = message => {
    git(['add', '-A']);
    git(['commit', '-m', message]);
  };

  return {
    directory,
    git,
    commit,
    path,
    readJson: relative => JSON.parse(readFileSync(path(relative), 'utf8')),
    writeJson: (relative, value) =>
      writeFileSync(path(relative), `${JSON.stringify(value)}\n`),
    sha: () => git(['rev-parse', 'HEAD']).stdout.trim(),
    seed() {
      git(['init', '-b', 'main']);
      git(['config', 'user.email', 'jovie-agent@example.com']);
      git(['config', 'user.name', 'Jovie Agent']);
      for (const spec of DESIGN_EXCEPTION_REGISTRIES) {
        const dest = path(spec.path);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(resolve(ROOT, spec.path), dest);
      }
      commit('base');
    },
    run: () =>
      spawnSync(process.execPath, [BIN], {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: 'pull_request',
          GITHUB_BASE_REF: 'main',
          DESIGN_EXCEPTION_REGISTRY_ROOT: directory,
        },
      }),
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  };
}

import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const RATCHET = join(REPO_ROOT, '.github/scripts/repository-docs-ratchet.sh');
const DOCS_SCRIPT = join(REPO_ROOT, 'scripts/repository_docs.py');
const OUTPUT = '.generated/REPOSITORY_SOURCES.md';

const directories = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** Tiny registry fixture: two registered sources, a regenerated projection. */
function freshTree() {
  const root = mkdtempSync(join(tmpdir(), 'jovie-docs-ratchet-'));
  directories.push(root);
  mkdirSync(join(root, 'scripts'), { recursive: true });
  writeFileSync(join(root, 'README.md'), '# fixture\n');
  writeFileSync(join(root, 'a.yml'), 'a: 1\n');
  writeFileSync(join(root, 'b.yml'), 'b: 1\n');
  writeFileSync(
    join(root, 'repository-docs.json'),
    JSON.stringify({
      schemaVersion: 1,
      repository: 'JovieInc/fixture',
      output: OUTPUT,
      entrypoints: ['README.md'],
      sources: [
        { path: 'a.yml', purpose: 'fixture source a' },
        { path: 'b.yml', purpose: 'fixture source b' },
      ],
      imports: [],
    })
  );
  cpSync(DOCS_SCRIPT, join(root, 'scripts/repository_docs.py'));
  writeFileSync(join(root, '.gitignore'), `/${OUTPUT}\n`);
  expect(spawnSync('git', ['init', '-q'], { cwd: root }).status).toBe(0);
  return root;
}

function generate(root) {
  return spawnSync('bash', [RATCHET], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_STEP_SUMMARY: join(root, 'summary') },
  });
}

describe('repository-docs-ratchet.sh', () => {
  it('publishes current source evidence on every run, even after concurrent edits', () => {
    const root = freshTree();
    expect(generate(root).status).toBe(0);
    const first = readFileSync(join(root, OUTPUT), 'utf8');
    expect(readFileSync(join(root, 'summary'), 'utf8')).toBe(first);
    for (const file of ['a.yml', 'b.yml']) {
      writeFileSync(join(root, file), 'changed');
      const result = generate(root);
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(join(root, OUTPUT), 'utf8')).not.toBe(first);
    }
  });

  it('rejects a tracked projection even if force-added', () => {
    const root = freshTree();
    expect(generate(root).status).toBe(0);
    expect(spawnSync('git', ['add', '-f', OUTPUT], { cwd: root }).status).toBe(
      0
    );
    expect(generate(root).status).toBe(1);
  });

  it('rejects missing sources instead of relying on a previous render', () => {
    const root = freshTree();
    expect(generate(root).status).toBe(0);
    rmSync(join(root, 'a.yml'));
    expect(generate(root).status).toBe(1);
  });

  it('refuses stamps, output redirection and tampered shared imports', () => {
    const root = freshTree();
    const path = join(root, 'repository-docs.json');
    const registry = JSON.parse(readFileSync(path, 'utf8'));
    for (const change of [
      { output: 'README.md' },
      { sources: [{ ...registry.sources[0], sha256: 'a'.repeat(64) }] },
      {
        imports: [
          {
            repository: 'fixture',
            revision: 'a'.repeat(40),
            path: 'a.yml',
            destination: 'a.yml',
            sha256: 'b'.repeat(64),
          },
        ],
      },
    ]) {
      writeFileSync(path, JSON.stringify({ ...registry, ...change }));
      expect(generate(root).status).toBe(1);
    }
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe('# fixture\n');
  });
});

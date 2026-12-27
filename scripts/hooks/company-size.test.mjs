import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { compare, LIMIT, lineCount, run } from '../company-guards/size.mjs';

const COMPANY_SIZE_GUARD = resolve(
  import.meta.dirname,
  '../company-guards/size.mjs'
);

test('company size ratchet counts like Company Guards and rejects growth', () => {
  assert.equal(lineCount('a\nb\n'), 2);
  assert.equal(lineCount('a\nb'), 2);
  assert.equal(LIMIT, 500);
  const file = 'scripts/lib/credentials-registry.mjs';
  assert.deepEqual(compare({ [file]: 688 }, { [file]: 687 }), [
    `${file}: grew 687 -> 688`,
  ]);
  assert.deepEqual(compare({ [file]: 687 }, { [file]: 687 }), []);
  assert.deepEqual(compare({ 'new/file.mjs': 501 }, {}), [
    'new/file.mjs: 501 lines, over 500 and not baselined',
  ]);
});

test('company size ratchet refuses to rewrite its baseline', () => {
  const result = spawnSync(
    process.execPath,
    [
      new URL('../company-guards/size.mjs', import.meta.url).pathname,
      '--update',
    ],
    { encoding: 'utf8' }
  );
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /--update is refused/);
});

test('company size guard rejects growth introduced only by merging main', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'size-merged-'));
  const git = args =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  const write = lines =>
    writeFileSync(join(cwd, 'source.mjs'), lines.join('\n') + '\n');
  const commit = message => {
    git(['add', '.']);
    git(['commit', '-qm', message]);
  };
  try {
    git(['init', '-q', '--initial-branch=main']);
    git(['config', 'user.name', 'Size Fixture']);
    git(['config', 'user.email', 'size@example.invalid']);
    const base = Array.from({ length: 499 }, (_, i) => `// line ${i}`);
    write(base);
    commit('base');
    const unchanged = spawnSync(
      process.execPath,
      [COMPANY_SIZE_GUARD, '--base-ref', 'main', '--combined-only'],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(unchanged.status, 0, unchanged.stderr);
    assert.match(unchanged.stdout, /size-500: 0 oversize file/);
    git(['switch', '-qc', 'repair']);
    write(['// repair addition', ...base]);
    commit('repair');
    git(['switch', '-q', 'main']);
    write([...base, '// main addition']);
    commit('main');
    git(['switch', '-q', 'repair']);

    assert.deepEqual(run({ cwd }).fails, []);
    assert.deepEqual(run({ cwd, baseRef: 'main' }).fails, [
      'merged tree: source.mjs: 501 lines, over 500 and not baselined',
    ]);
    // The Company Guards job runs --combined-only: report the merge verdict
    // alone, and fail the job on it.
    const combined = spawnSync(
      process.execPath,
      [COMPANY_SIZE_GUARD, '--base-ref', 'main', '--combined-only'],
      { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } }
    );
    assert.equal(combined.status, 1, combined.stderr);
    assert.match(
      combined.stdout,
      /^::error title=size-500 combined tree::merged tree: source\.mjs: 501 lines/m
    );
    assert.match(
      combined.stderr,
      /size-500: merged tree: source\.mjs: 501 lines/
    );
    assert.match(combined.stdout, /size-500: 1 oversize file/);
    assert.doesNotMatch(combined.stderr, /size-500: source\.mjs: 501/);
    // Removing the branch's addition leaves a valid 500-line merge.
    write(base);
    commit('repair within budget');
    assert.deepEqual(run({ cwd, baseRef: 'main' }).fails, []);
    assert.throws(() => run({ cwd, baseRef: 'missing-main' }));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('rebasing onto origin/main does not make inherited overflow a publication failure', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'size-rebased-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (file, lines) =>
    writeFileSync(join(cwd, file), '// line\n'.repeat(lines));
  const commit = message => {
    git('add', '.');
    git('commit', '-qm', message);
  };
  try {
    git('init', '-q', '--initial-branch=main');
    git('config', 'user.name', 'Size Fixture');
    git('config', 'user.email', 'size@example.invalid');
    write('inherited.mjs', 500);
    commit('base');
    git('switch', '-qc', 'feature');
    write('feature.mjs', 1);
    commit('unrelated change');
    git('update-ref', 'refs/remotes/origin/feature', 'HEAD');
    git('switch', '-q', 'main');
    write('inherited.mjs', 501);
    commit('overflow on main');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', '-q', 'feature');
    git('rebase', 'origin/main');

    assert.match(
      git('diff', '--name-only', 'origin/feature', 'HEAD'),
      /inherited/
    );
    assert.equal(
      git('diff', '--name-only', 'origin/main...HEAD'),
      'feature.mjs'
    );
    assert.deepEqual(run({ cwd, baseRef: 'origin/main' }).fails, []);
    assert.deepEqual(run({ cwd }).fails, [
      'inherited.mjs: 501 lines, over 500 and not baselined',
    ]);

    write('inherited.mjs', 502);
    commit('grow the inherited file on the feature branch');
    assert.ok(
      run({ cwd, baseRef: 'origin/main' }).fails.includes(
        'inherited.mjs: 502 lines, over 500 and not baselined'
      )
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('a shallow queue checkout scopes size to protected main, not its speculative predecessor', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'size-queue-base-'));
  const origin = join(scratch, 'origin');
  const checkout = join(scratch, 'checkout');
  const git = (cwd, ...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (file, text) => writeFileSync(join(origin, file), text);
  const commit = message => {
    git(origin, 'add', '.');
    git(origin, 'commit', '-qm', message);
    return git(origin, 'rev-parse', 'HEAD');
  };
  try {
    git(scratch, 'init', '-q', '--initial-branch=main', origin);
    git(origin, 'config', 'user.name', 'Size Fixture');
    git(origin, 'config', 'user.email', 'size@example.invalid');
    git(origin, 'config', 'uploadpack.allowFilter', 'true');
    write('source.mjs', '// line\n'.repeat(500));
    const protectedBase = commit('protected main');
    git(origin, 'switch', '-qc', 'queue');
    write('source.mjs', '// line\n'.repeat(501));
    const predecessor = commit('red predecessor');
    write('unrelated.md', 'unrelated change\n');
    commit('successor');
    git(origin, 'switch', '-q', 'main');
    write('main.md', 'main advanced since the queue was built\n');
    commit('advance main');

    git(
      scratch,
      'clone',
      '-q',
      '--depth=1',
      '--branch=queue',
      `file://${origin}`,
      checkout
    );
    assert.equal(git(checkout, 'rev-parse', '--is-shallow-repository'), 'true');
    const result = spawnSync(
      'bash',
      [
        new URL('../company-guards/merge-group-size-base.sh', import.meta.url)
          .pathname,
      ],
      { cwd: checkout, encoding: 'utf8', timeout: 15000 }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), protectedBase);
    assert.equal(
      git(checkout, 'diff', '--name-only', predecessor, 'HEAD'),
      'unrelated.md'
    );
    assert.equal(
      git(checkout, 'diff', '--name-only', result.stdout.trim(), 'HEAD'),
      'source.mjs\nunrelated.md'
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('a cold guard cache cannot modify the committing repository index or Git state', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'size-warm-index-'));
  const parent = join(scratch, 'parent');
  const remote = join(scratch, 'ci');
  const git = (cwd, ...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const init = cwd => {
    mkdirSync(cwd);
    git(cwd, 'init', '-q');
    git(cwd, 'config', 'user.name', 'Fixture');
    git(cwd, 'config', 'user.email', 'fixture@example.invalid');
  };
  try {
    init(remote);
    mkdirSync(join(remote, 'guards'));
    mkdirSync(join(remote, 'canon'));
    writeFileSync(
      join(remote, 'guards/size.mjs'),
      'export const LIMIT = 500;\n'
    );
    writeFileSync(join(remote, 'canon/COMPANY.md'), 'CI fixture canon\n');
    git(remote, 'add', '.');
    git(remote, '-c', 'commit.gpgSign=false', 'commit', '-qm', 'fixture');
    const pin = git(remote, 'rev-parse', 'HEAD');
    init(parent);
    mkdirSync(join(parent, '.github/workflows'), { recursive: true });
    writeFileSync(
      join(parent, '.github/workflows/company-guards.yml'),
      `# ci-ref: ${pin}\n`
    );
    writeFileSync(join(parent, 'source.txt'), 'original\n');
    git(parent, 'add', '.');
    git(parent, '-c', 'commit.gpgSign=false', 'commit', '-qm', 'parent');
    writeFileSync(join(parent, 'source.txt'), 'staged work\n');
    git(parent, 'add', 'source.txt');
    const index = resolve(
      parent,
      git(parent, 'rev-parse', '--git-path', 'index')
    );
    const before = readFileSync(index);
    const head = git(parent, 'rev-parse', 'HEAD');
    const script = new URL('./company-size-local.sh', import.meta.url).pathname;
    /** @type {Array<[string, Record<string, string>]>} */
    const cases = [
      ['index', { GIT_INDEX_FILE: index }],
      [
        'repository',
        {
          GIT_INDEX_FILE: index,
          GIT_DIR: join(parent, '.git'),
          GIT_WORK_TREE: parent,
          GIT_COMMON_DIR: join(parent, '.git'),
        },
      ],
    ];
    for (const [label, extra] of cases) {
      const cache = join(scratch, label);
      const run = spawnSync('bash', [script, '--warm'], {
        cwd: parent,
        encoding: 'utf8',
        timeout: 15000,
        env: {
          ...process.env,
          ...extra,
          XDG_CACHE_HOME: cache,
          JOVIE_CI_REMOTE: remote,
        },
      });
      assert.equal(run.status, 0, run.stderr);
      assert.ok(existsSync(join(cache, 'jovie-ci', pin, 'guards/size.mjs')));
      assert.deepEqual(
        readFileSync(index),
        before,
        `${label}: parent index must remain byte-identical`
      );
      assert.equal(git(parent, 'rev-parse', 'HEAD'), head);
      assert.equal(
        readFileSync(join(parent, 'source.txt'), 'utf8'),
        'staged work\n'
      );
      assert.equal(existsSync(join(parent, 'guards')), false);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

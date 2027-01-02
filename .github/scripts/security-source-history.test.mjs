import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const helper = join(repoRoot, '.github/scripts/security-source-history.sh');
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const fixtureText = readFileSync(
  join(repoRoot, 'scripts/security/gitleaks-backup-fixture.txt'),
  'utf8'
).replaceAll(' # trufflehog:ignore', '');
const gitEnv = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'History fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.test',
  GIT_COMMITTER_NAME: 'History fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.test',
  GIT_TERMINAL_PROMPT: '0',
};
for (const key of [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
]) {
  delete gitEnv[key];
}

function git(cwd, args, options = {}) {
  return execFileSync(realGit, args, {
    cwd,
    env: gitEnv,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 15_000,
    ...options,
  }).trim();
}

function temp(t) {
  const root = mkdtempSync(join(tmpdir(), 'security-source-history-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function importBaseHistory(seed, tree, depth, epoch) {
  const ref = 'refs/heads/fixture-base';
  const identity = `${gitEnv.GIT_COMMITTER_NAME} <${gitEnv.GIT_COMMITTER_EMAIL}>`;
  const stream = ['feature done\n'];
  for (let i = 0; i < depth; i += 1) {
    const message = `base ${i}\n`;
    stream.push(
      `commit ${ref}\nmark :${i + 1}\ncommitter ${identity} ${epoch + i + 1} +0000\n`,
      `data ${Buffer.byteLength(message)}\n${message}`,
      i === 0 ? `M 040000 ${tree} \n` : `from :${i}\n`,
      `\nget-mark :${i + 1}\n`
    );
  }
  stream.push('done\n');
  const history = git(seed, ['fast-import', '--quiet'], {
    input: stream.join(''),
  }).split('\n');
  assert.equal(history.length, depth);
  git(seed, ['update-ref', '-d', ref]);
  return history;
}

function repository(t, { baseDepth = 320 } = {}) {
  const root = temp(t);
  const seed = join(root, 'seed');
  git(root, ['init', '--quiet', '--initial-branch=main', seed]);
  git(seed, ['config', 'uploadpack.allowFilter', 'true']);
  git(seed, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
  let epoch = 1_735_689_600;
  const cleanBlob = git(seed, ['hash-object', '-w', '--stdin'], {
    input: 'public fixture\n',
  });
  const secretBlob = git(seed, ['hash-object', '-w', '--stdin'], {
    input: fixtureText,
  });
  const cleanTree = git(seed, ['mktree'], {
    input: `100644 blob ${cleanBlob}\tfixture.txt\n`,
  });
  const secretTree = git(seed, ['mktree'], {
    input: `100644 blob ${cleanBlob}\tfixture.txt\n100644 blob ${secretBlob}\tsettings.local.json.backup\n`,
  });
  function commit(tree, parents, message, timestamp = ++epoch) {
    return git(
      seed,
      ['commit-tree', tree, ...parents.flatMap(p => ['-p', p])],
      {
        input: `${message}\n`,
        env: {
          ...gitEnv,
          GIT_AUTHOR_DATE: `@${timestamp} +0000`,
          GIT_COMMITTER_DATE: `@${timestamp} +0000`,
        },
      }
    );
  }
  const history = importBaseHistory(seed, cleanTree, baseDepth, epoch);
  epoch += baseDepth;
  const base = history.at(-1);
  const introduced = commit(secretTree, [base], 'introduce historical bait');
  const removed = commit(cleanTree, [introduced], 'remove historical bait');
  const head = commit(cleanTree, [removed], 'clean source head');
  function publish(source = head, currentBase = base) {
    git(seed, ['update-ref', 'refs/heads/main', currentBase]);
    git(seed, ['update-ref', 'refs/heads/feature', source]);
    return { ...fixture, head: source, base: currentBase };
  }
  const fixture = {
    root,
    seed,
    commit,
    cleanTree,
    secretTree,
    secretBlob,
    history,
    base,
    head,
    introduced,
    removed,
    publish,
  };
  return publish();
}

function checkout(fixture, name = 'checkout', shallow = true) {
  const path = join(fixture.root, name);
  git(fixture.root, [
    'clone',
    '--quiet',
    ...(shallow ? ['--depth=1'] : ['--no-hardlinks']),
    '--branch=feature',
    shallow ? pathToFileURL(fixture.seed).href : fixture.seed,
    path,
  ]);
  return path;
}

function prepare(cwd, head, env = {}) {
  return spawnSync('bash', [helper], {
    cwd,
    encoding: 'utf8',
    env: {
      ...gitEnv,
      SOURCE_HEAD_SHA: head,
      TARGET_BASE_REF: 'main',
      ...env,
    },
    timeout: 30_000,
    maxBuffer: 2_000_000,
  });
}

function assertSameRange(fixture, path) {
  const fullBase = git(fixture.seed, [
    'merge-base',
    fixture.base,
    fixture.head,
  ]);
  const actualBase = git(path, [
    'merge-base',
    'refs/remotes/origin/main',
    fixture.head,
  ]);
  assert.equal(actualBase, fullBase);
  const full = git(fixture.seed, ['rev-list', `${fullBase}..${fixture.head}`])
    .split('\n')
    .filter(Boolean)
    .sort();
  const actual = git(path, ['rev-list', `${actualBase}..HEAD`])
    .split('\n')
    .filter(Boolean)
    .sort();
  assert.deepEqual(actual, full);
  assert.equal(git(path, ['rev-parse', 'HEAD']), fixture.head);
  // Compare the actual scanner-facing patches, including deleted historical
  // files and every non-merge commit diff, rather than only final-tree content.
  const args = ['log', '--format=%H', '--full-history', '--no-merges', '-p'];
  assert.equal(
    git(path, [...args, `${actualBase}..HEAD`]),
    git(fixture.seed, [...args, `${fullBase}..${fixture.head}`])
  );
  return actual;
}

test('batched base history has the same commit objects as commit-tree', t => {
  const fixture = repository(t, { baseDepth: 3 });
  let parents = [];
  for (const [index, oid] of fixture.history.entries()) {
    const reference = fixture.commit(
      fixture.cleanTree,
      parents,
      `base ${index}`,
      1_735_689_601 + index
    );
    assert.equal(oid, reference);
    parents = [reference];
  }
  assert.equal(
    git(fixture.seed, ['for-each-ref', '--format=%(refname)']),
    'refs/heads/feature\nrefs/heads/main'
  );
});

test('bounded blobless fetch preserves introduced-then-deleted source history', t => {
  const fixture = repository(t);
  const path = checkout(fixture);
  const result = prepare(path, fixture.head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bounded depth=64 blobless diff-hydrated/);
  assert.equal(git(path, ['rev-parse', '--is-shallow-repository']), 'true');
  const commits = assertSameRange(fixture, path);
  assert.ok(commits.includes(fixture.introduced));
  assert.ok(commits.includes(fixture.removed));
  assert.equal(
    git(path, ['show', `${fixture.introduced}:settings.local.json.backup`]),
    fixtureText.trim()
  );
  assert.throws(() => git(path, ['cat-file', '-e', fixture.history[0]]));
});

test('deepens when a merged side branch has an unseen source boundary', t => {
  const fixture = repository(t);
  let side = fixture.history[80];
  let hiddenIntroduction;
  for (let i = 0; i < 140; i += 1) {
    side = fixture.commit(
      i === 0 ? fixture.secretTree : fixture.cleanTree,
      [side],
      `side ${i}`
    );
    if (i === 0) hiddenIntroduction = side;
  }
  const head = fixture.commit(
    fixture.cleanTree,
    [fixture.head, side],
    'merge side'
  );
  const merged = fixture.publish(head);
  const path = checkout(merged);
  const result = prepare(path, head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bounded depth=256 blobless diff-hydrated/);
  assert.ok(assertSameRange(merged, path).includes(hiddenIntroduction));
});

test('deepens base-side history before accepting a potentially stale merge base', t => {
  const fixture = repository(t);
  let hiddenBase = fixture.introduced;
  for (let i = 0; i < 140; i += 1) {
    hiddenBase = fixture.commit(
      fixture.cleanTree,
      [hiddenBase],
      `base side ${i}`
    );
  }
  const liveBase = fixture.commit(
    fixture.cleanTree,
    [fixture.base, hiddenBase],
    'base merges source ancestor through long side history'
  );
  const merged = fixture.publish(fixture.head, liveBase);
  const path = checkout(merged);
  const result = prepare(path, merged.head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bounded depth=256 blobless diff-hydrated/);
  assertSameRange(merged, path);
  assert.equal(
    git(path, ['merge-base', 'origin/main', 'HEAD']),
    fixture.introduced
  );
});

test('deepens when the merge base itself remains a shallow boundary', t => {
  const fixture = repository(t);
  let head = fixture.base;
  let base = fixture.base;
  for (let i = 0; i < 63; i += 1) {
    head = fixture.commit(
      i === 0 ? fixture.secretTree : fixture.cleanTree,
      [head],
      `source after fork ${i}`
    );
    base = fixture.commit(fixture.cleanTree, [base], `base after fork ${i}`);
  }
  const diverged = fixture.publish(head, base);
  const path = checkout(diverged);
  const result = prepare(path, head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bounded depth=256 blobless diff-hydrated/);
  assertSameRange(diverged, path);
});

test('falls back to full history for a source range beyond bounded depths', t => {
  const fixture = repository(t, { baseDepth: 80 });
  let head = fixture.head;
  for (let i = 0; i < 300; i += 1) {
    head = fixture.commit(fixture.cleanTree, [head], `long source ${i}`);
  }
  const long = fixture.publish(head);
  const path = checkout(long);
  const result = prepare(path, head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /history \(full\)/);
  assert.equal(git(path, ['rev-parse', '--is-shallow-repository']), 'false');
  assertSameRange(long, path);
});

test('keeps the original head and uses full history for clock-skewed source commits', t => {
  const fixture = repository(t);
  const head = fixture.commit(
    fixture.cleanTree,
    [fixture.head],
    'older head',
    1_735_689_600
  );
  const skewed = fixture.publish(head);
  const path = checkout(skewed);
  const result = prepare(path, head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /history \(full\)/);
  assert.equal(git(path, ['rev-parse', '--is-shallow-repository']), 'false');
  assertSameRange(skewed, path);
});

test('uses full history for a clock-skewed interior source commit', t => {
  const fixture = repository(t);
  const first = fixture.commit(
    fixture.secretTree,
    [fixture.base],
    'older interior source commit',
    1_735_689_610
  );
  const removed = fixture.commit(fixture.cleanTree, [first], 'remove old bait');
  const head = fixture.commit(
    fixture.cleanTree,
    [removed],
    'recent source head'
  );
  const skewed = fixture.publish(head);
  const path = checkout(skewed);
  const result = prepare(path, head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /history \(full\)/);
  assert.equal(git(path, ['rev-parse', '--is-shallow-repository']), 'false');
  assert.ok(assertSameRange(skewed, path).includes(first));
});

test('multiple merge bases use the complete-history scanner choice', t => {
  const fixture = repository(t);
  const a = fixture.commit(fixture.cleanTree, [fixture.base], 'branch a');
  const b = fixture.commit(fixture.cleanTree, [fixture.base], 'branch b');
  const head = fixture.commit(fixture.cleanTree, [a, b], 'merge a b');
  const base = fixture.commit(fixture.cleanTree, [b, a], 'merge b a');
  const crossed = fixture.publish(head, base);
  const path = checkout(crossed);
  const result = prepare(path, head);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /history \(full\)/);
  assertSameRange(crossed, path);
});

test('a complete checkout is not shortened', t => {
  const fixture = repository(t, { baseDepth: 10 });
  const path = checkout(fixture, 'full-checkout', false);
  const result = prepare(path, fixture.head);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git(path, ['rev-parse', '--is-shallow-repository']), 'false');
  assertSameRange(fixture, path);
});

test('rejects an exact-head mismatch before preparing any scan range', t => {
  const fixture = repository(t, { baseDepth: 10 });
  const path = checkout(fixture);
  const result = prepare(path, fixture.base);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /exact source head/);
  assert.equal(git(path, ['rev-parse', '--is-shallow-repository']), 'true');
});

test('checks HEAD again after a fetch changes local state', t => {
  const fixture = repository(t, { baseDepth: 10 });
  const path = checkout(fixture);
  const wrapper = join(fixture.root, 'git');
  writeFileSync(
    wrapper,
    `#!/bin/sh\n"$HISTORY_REAL_GIT" "$@"\nstatus=$?\nfor arg in "$@"; do\n  if [ "$arg" = fetch ] && [ "$status" -eq 0 ]; then\n    "$HISTORY_REAL_GIT" update-ref --no-deref HEAD refs/remotes/origin/main\n  fi\ndone\nexit "$status"\n`,
    { mode: 0o755 }
  );
  const result = prepare(path, fixture.head, {
    PATH: `${fixture.root}:${process.env.PATH}`,
    HISTORY_REAL_GIT: realGit,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /exact source head/);
});

test('rejects filtered and promisor repositories instead of lazy-fetching proof', async t => {
  for (const [key, value] of [
    ['extensions.partialClone', 'origin'],
    ['remote.origin.promisor', 'true'],
    ['remote.origin.partialclonefilter', 'blob:none'],
  ]) {
    await t.test(key, child => {
      const fixture = repository(child, { baseDepth: 2 });
      const path = checkout(fixture);
      git(path, ['config', key, value]);
      const result = prepare(path, fixture.head);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /cannot prove full-blob/);
    });
  }
});

test('rejects object replacements that could change downstream scanner history', t => {
  const fixture = repository(t, { baseDepth: 2 });
  const path = checkout(fixture, 'full-checkout', false);
  git(path, ['replace', fixture.introduced, fixture.base]);
  const result = prepare(path, fixture.head);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /replacement objects/);
  assert.doesNotMatch(result.stdout, /Prepared full-blob/);
});

test('missing and corrupt historical objects fail although the final tree is clean', async t => {
  for (const kind of ['missing-blob', 'corrupt-blob', 'missing-tree']) {
    await t.test(kind, child => {
      const fixture = repository(child, { baseDepth: 2 });
      const path = checkout(fixture, 'full-checkout', false);
      const oid =
        kind === 'missing-tree' ? fixture.secretTree : fixture.secretBlob;
      const object = join(
        path,
        '.git',
        'objects',
        oid.slice(0, 2),
        oid.slice(2)
      );
      if (kind === 'corrupt-blob')
        writeFileSync(object, 'invalid compressed object');
      else rmSync(object);
      const result = prepare(path, fixture.head);
      assert.notEqual(result.status, 0);
      assert.match(
        result.stderr,
        /missing|corrupt|fetch failed|bad object|unable to unpack/
      );
      assert.doesNotMatch(result.stdout, /Prepared full-blob/);
    });
  }
});

test('an unavailable remote is a failed scan preparation', t => {
  const fixture = repository(t, { baseDepth: 2 });
  const path = checkout(fixture);
  git(path, [
    'remote',
    'set-url',
    'origin',
    pathToFileURL(join(fixture.root, 'absent')).href,
  ]);
  const result = prepare(path, fixture.head);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /fetch failed/);
});

test('unrelated source and base ancestry cannot become an empty success', t => {
  const fixture = repository(t, { baseDepth: 2 });
  const orphan = fixture.commit(fixture.cleanTree, [], 'unrelated root');
  const unrelated = fixture.publish(orphan);
  const path = checkout(unrelated);
  const result = prepare(path, orphan);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no provable common ancestry/);
});

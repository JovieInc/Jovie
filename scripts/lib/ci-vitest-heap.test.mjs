import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';
import { vitestBudget } from './ci-vitest-heap.mjs';

test('forks fit CPU and memory with coordinator and native headroom', () => {
  assert.deepEqual(vitestBudget(2, 16384), { workers: 2, heap: 2048 });
  assert.deepEqual(vitestBudget(32, 16384), { workers: 4, heap: 2048 });
  assert.deepEqual(vitestBudget(8, 8192), { workers: 2, heap: 2048 });
  assert.deepEqual(vitestBudget(8, 3072), { workers: 1, heap: 1536 });
  assert.throws(() => vitestBudget(8, 2048), /Insufficient/);
  assert.throws(() => vitestBudget(0, 8192), /Invalid/);
});

function checkBudget(run) {
  assert.match(
    run,
    /^budget=\$\(node (?:scripts\/lib\/ci-vitest-heap\.mjs|"\$heap_tool") "\$\(nproc\)"\)\s+read -r workers heap <<< "\$budget"\s+export NODE_OPTIONS="--max-old-space-size=\$heap"/m
  );
  assert.equal(run.match(/--max-old-space-size/g)?.length, 1);
  assert.equal(run.match(/--maxWorkers/g)?.length, 1);
  assert.match(
    run,
    /--pool=forks "?--maxWorkers="?[$]workers" --fileParallelism/
  );
}

test('JOV-INV-049: both web unit lanes consume the fork budget', () => {
  for (const [file, job, step] of [
    ['ci', 'ci-unit-tests', 'Run unit tests'],
    [
      'source-validation',
      'unit',
      'Run web unit tests related to the exact PR diff',
    ],
  ]) {
    const workflow =
      /** @type {{jobs: Record<string, {steps: {name:string,run:string,env?:Record<string,string>}[]}>}} */ (
        load(readFileSync(`.github/workflows/${file}.yml`, 'utf8'))
      );
    const run = workflow.jobs[job].steps.find(s => s.name === step)?.run;
    assert.ok(run);
    checkBudget(run);
    if (file === 'source-validation') {
      const sourceStep = workflow.jobs[job].steps.find(s => s.name === step);
      assert.equal(
        sourceStep?.env?.SOURCE_BASE_SHA,
        '${{ needs.source-base.outputs.sha }}'
      );
      assert.ok(run.includes('git hash-object --no-filters'));
      assert.ok(run.includes('git cat-file blob "$heap_blob" > "$heap_tool"'));
    }
    assert.throws(() => checkBudget(run.replace('$workers', '$(nproc)')));
    assert.throws(() =>
      checkBudget(
        run.replace('--max-old-space-size=$heap', '--max-old-space-size=3072')
      )
    );
  }
});

test('profiled suites do not reintroduce per-case graph resets', () => {
  for (const [file, limit] of Object.entries({
    'api/chat/onboarding-handler': 0,
    'auth/waitlist-gating': 5,
    'app/public-surface-guardrails': 4,
  })) {
    const source = readFileSync(`apps/web/tests/unit/${file}.test.ts`, 'utf8');
    assert.ok(
      (source.match(/vi\.resetModules\(/g)?.length ?? 0) <= limit,
      file
    );
    assert.doesNotMatch(source, /beforeEach\([^{}]*\{\s*vi\.resetModules\(/);
  }
});

test('pinned fallback serves an untouched old head, never resurrects a deleted helper', t => {
  const root = mkdtempSync(join(tmpdir(), 'pinned-heap-policy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scratch = join(root, 'runner');
  mkdirSync(scratch);
  const fixture = join(root, 'repo');
  mkdirSync(fixture);
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: fixture,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgSign', 'false');
  const commit = message => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  writeFileSync(join(fixture, 'README'), 'fixture');
  const old = commit('old root');
  const relative = 'scripts/lib/ci-vitest-heap.mjs';
  mkdirSync(join(fixture, 'scripts/lib'), { recursive: true });
  const helper = join(fixture, relative);
  writeFileSync(helper, "console.log('1 1536');");
  const pinned = commit('pin policy');
  const workflow =
    /** @type {{jobs: {unit: {steps: Array<{name?: string, run?: string}>}}}} */ (
      load(readFileSync('.github/workflows/source-validation.yml', 'utf8'))
    );
  const command = workflow.jobs.unit.steps.find(
    step => step.name === 'Run web unit tests related to the exact PR diff'
  )?.run;
  assert.ok(
    typeof command === 'string',
    'exact source unit step must be executable'
  );
  const shell =
    command.split('pnpm --filter')[0] + 'printf "%s:%s\\n" "$workers" "$heap"';
  const run = (cwd, pin) =>
    spawnSync('bash', ['-c', shell], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        RUNNER_TEMP: scratch,
        SOURCE_BASE_SHA: pin,
        GIT_NO_LAZY_FETCH: '1',
      },
    });

  writeFileSync(helper, "console.log('2 1792');");
  commit('source changes the helper');
  assert.equal(run(fixture, pinned).stdout.trim(), '2:1792');
  writeFileSync(helper, "console.log('9 2048');");
  assert.equal(run(fixture, pinned).status, 1);
  git('restore', relative);
  rmSync(helper);
  assert.equal(run(fixture, pinned).status, 1);
  symlinkSync(join(root, 'absent'), helper);
  assert.equal(run(fixture, pinned).status, 1);
  git('restore', relative);

  rmSync(helper);
  commit('source deletes tracked helper');
  assert.equal(run(fixture, pinned).status, 1);
  mkdirSync(join(fixture, 'scripts/lib'), { recursive: true });
  writeFileSync(helper, "console.log('1 1536');");
  assert.equal(run(fixture, pinned).status, 1);
  rmSync(helper);

  git('switch', '--detach', old);
  assert.equal(run(fixture, pinned).stdout.trim(), '1:1536');
  assert.equal(run(fixture, old).status, 1);
  assert.equal(run(fixture, 'refs/heads/main').status, 1);
  assert.notEqual(run(fixture, 'f'.repeat(40)).status, 0);

  mkdirSync(join(fixture, 'scripts/lib'), { recursive: true });
  writeFileSync(helper, "console.log('3 2048');");
  commit('source adds helper from a pre-helper fork');
  rmSync(helper);
  commit('source deletes its own helper');
  assert.equal(run(fixture, pinned).status, 1);

  const commitTree = (tree, parents, message) =>
    git(
      'commit-tree',
      tree,
      ...parents.flatMap(parent => ['-p', parent]),
      '-m',
      message
    );
  const oldTree = git('rev-parse', `${old}^{tree}`);
  const pinnedTree = git('rev-parse', `${pinned}^{tree}`);
  const left = commitTree(oldTree, [old], 'left fork');
  const right = commitTree(oldTree, [old], 'right fork');
  const ambiguousSource = commitTree(
    oldTree,
    [left, right],
    'source criss-cross'
  );
  const ambiguousPin = commitTree(
    pinnedTree,
    [right, left],
    'target criss-cross'
  );
  assert.equal(
    git('merge-base', '--all', ambiguousPin, ambiguousSource).split('\n')
      .length,
    2
  );
  git('switch', '--detach', ambiguousSource);
  const ambiguous = run(fixture, ambiguousPin);
  assert.equal(ambiguous.status, 1);
  assert.equal(ambiguous.stdout, '');

  // The pinned commit, its ancestry and path all exist, but the actual
  // helper object is unavailable (for example an interrupted promisor fetch).
  const treeWith = line =>
    execFileSync('git', ['mktree', '--missing'], {
      cwd: fixture,
      encoding: 'utf8',
      input: line + '\n',
    }).trim();
  const missingBlob = 'e'.repeat(40);
  const libTree = treeWith(`100644 blob ${missingBlob}\tci-vitest-heap.mjs`);
  const scriptsTree = treeWith(`040000 tree ${libTree}\tlib`);
  const unavailableTree = treeWith(`040000 tree ${scriptsTree}\tscripts`);
  const unavailablePin = commitTree(
    unavailableTree,
    [old],
    'pin without helper object'
  );
  git('switch', '--detach', old);
  const unavailable = run(fixture, unavailablePin);
  assert.notEqual(unavailable.status, 0);
  assert.equal(unavailable.stdout, '');
  assert.match(
    unavailable.stderr,
    /bad file|bad object|could not get object info|Not a valid object name/
  );

  const allocated = readdirSync(scratch);
  const badPinHelper = (mode, type, object, message) => {
    const lib = treeWith(`${mode} ${type} ${object}\tci-vitest-heap.mjs`);
    const scripts = treeWith(`040000 tree ${lib}\tlib`);
    const rootTree = treeWith(`040000 tree ${scripts}\tscripts`);
    return commitTree(rootTree, [old], message);
  };
  // The name in a symlink blob is itself valid JavaScript. Treating every
  // blob as regular source would execute it and report a plausible budget.
  mkdirSync(join(fixture, 'scripts/lib'), { recursive: true });
  symlinkSync("console.log('7 4096');", helper);
  const symlinkPin = commit('pin with symlink helper');
  git('switch', '--detach', old);
  const treeNode = treeWith(
    `100644 blob ${git('rev-parse', `${pinned}:${relative}`)}\tindex.mjs`
  );
  const treePin = badPinHelper(
    '040000',
    'tree',
    treeNode,
    'pin with tree helper'
  );
  const gitlinkPin = badPinHelper(
    '160000',
    'commit',
    pinned,
    'pin with submodule helper'
  );
  for (const malformed of [symlinkPin, treePin, gitlinkPin]) {
    const rejected = run(fixture, malformed);
    assert.equal(rejected.status, 1);
    assert.equal(rejected.stdout, '');
    assert.match(rejected.stderr, /not a regular Git blob/);
    assert.deepEqual(readdirSync(scratch), allocated);
  }

  // A malformed tree may claim 100644 while referring to an annotated
  // tag; cat-file blob alone would peel the tag and accept its target.
  const tagged = `object ${git('rev-parse', `${pinned}:${relative}`)}\ntype blob\ntag heap\ntagger Fixture <fixture@example.invalid> 1000000000 +0000\n\npinned helper tag\n`;
  const tagInput = ['hash-object', '-t', 'tag', '--stdin'];
  const tagObject = write =>
    execFileSync('git', [...tagInput, ...(write ? ['-w'] : [])], {
      cwd: fixture,
      encoding: 'utf8',
      input: tagged,
    }).trim();
  const malformedPin = badPinHelper(
    '100644',
    'blob',
    tagObject(false),
    'pin claims regular blob mode but contains a tag'
  );
  tagObject(true);
  const wrongObject = run(fixture, malformedPin);
  assert.equal(wrongObject.status, 1);
  assert.equal(wrongObject.stdout, '');
  assert.deepEqual(readdirSync(scratch), allocated);

  const shallow = join(root, 'shallow');
  git('clone', '--depth=1', `file://${fixture}`, shallow);
  assert.equal(run(shallow, pinned).status, 1);
});

test('pinned helper consumes exactly one LF-terminated Git tree tuple', t => {
  const root = mkdtempSync(join(tmpdir(), 'pinned-heap-tuple-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workflow =
    /** @type {{jobs: {unit: {steps: Array<{name?: string, run?: string}>}}}} */ (
      load(readFileSync('.github/workflows/source-validation.yml', 'utf8'))
    );
  const command = workflow.jobs.unit.steps.find(
    step => step.name === 'Run web unit tests related to the exact PR diff'
  )?.run;
  assert.ok(typeof command === 'string');
  const block = command.match(
    /^  heap_entry=.*\n[\s\S]*?^  \[\[ "\$\(git cat-file -t.*$/m
  )?.[0];
  assert.ok(block);
  const sha = 'a'.repeat(40);
  const pathname = 'scripts/lib/ci-vitest-heap.mjs';
  const row = (mode = '100644', type = 'blob', id = sha, name = pathname) =>
    `${mode} ${type} ${id}\t${name}`;
  const fixture = join(root, 'tree-output');
  /** @type {Array<[string, string, string, string, number]>} */
  const cases = [
    ['regular 644', row() + '\n', 'blob', '0', 0],
    ['regular 755', row('100755') + '\n', 'blob', '0', 0],
    ['empty', '', 'blob', '0', 1],
    ['missing terminal LF', row(), 'blob', '0', 1],
    ['CRLF terminator', row() + '\r\n', 'blob', '0', 1],
    ['extra terminal LF', row() + '\n\n', 'blob', '0', 1],
    ['multiple entries', row() + '\n' + row() + '\n', 'blob', '0', 1],
    ['unexpected NUL', row() + '\u0000\n', 'blob', '0', 1],
    [
      'incorrect exact path',
      row('100644', 'blob', sha, 'different.mjs') + '\n',
      'blob',
      '0',
      1,
    ],
    ['malformed delimiter', row().replace('\t', ' ') + '\n', 'blob', '0', 1],
    [
      'malformed object ID',
      row('100644', 'blob', sha.slice(1)) + '\n',
      'blob',
      '0',
      1,
    ],
    ['symlink', row('120000') + '\n', 'blob', '0', 1],
    ['tree', row('040000', 'tree') + '\n', 'tree', '0', 1],
    ['gitlink', row('160000', 'commit') + '\n', 'commit', '0', 1],
    ['object type disagrees', row() + '\n', 'tag', '0', 1],
    ['Git failed despite printing valid output', row() + '\n', 'blob', '2', 2],
  ];
  for (const [name, output, type, exit, expected] of cases) {
    writeFileSync(fixture, output);
    const result = spawnSync(
      'bash',
      [
        '-c',
        `set -euo pipefail
git() {
  if [[ "$1" == ls-tree ]]; then
    cat "$TREE_FIXTURE"
    return "$TREE_STATUS"
  fi
  printf '%s\\n' "$OBJECT_TYPE"
}
${block}`,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: root,
          SOURCE_BASE_SHA: sha,
          heap_tool: pathname,
          TREE_FIXTURE: fixture,
          TREE_STATUS: exit,
          OBJECT_TYPE: type,
        },
      }
    );
    assert.equal(result.status, expected, `${name}: ${result.stderr}`);
    assert.deepEqual(readdirSync(root), ['tree-output'], name);
  }
});

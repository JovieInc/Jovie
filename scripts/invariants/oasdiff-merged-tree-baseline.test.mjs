import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

import {
  changedFilesSince,
  checkOasdiffBreakingChange,
  resolveComparisonBase,
} from './oasdiff-breaking-change.mjs';

const BASE_DOCUMENT = JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'Jovie Artist API', version: '1' },
  paths: {
    '/api/v1/profiles/{handle}': {
      get: {
        responses: {
          200: {
            description: 'ok',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { followers: { type: 'integer' } },
                },
              },
            },
          },
        },
      },
    },
  },
});

function breakingDocument() {
  return JSON.stringify({
    openapi: '3.0.0',
    info: { title: 'Jovie Artist API', version: '2' },
    paths: {
      '/api/v1/profiles/{handle}': {
        get: {
          responses: {
            200: {
              description: 'ok',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { followers: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
}

const BREAKING_ANNOTATIONS = [
  '::error title=response-property-type-changed,file=/tmp/x/revision-openapi.json::in API GET /api/v1/profiles/{handle} the `followers` property type changed',
];

function specRepository(t) {
  const root = mkdtempSync(join(tmpdir(), 'jovie-oasdiff-tree-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  );
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args],
      {
        cwd: root,
        env,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    ).trim();
  const spec = join(root, 'apps/web/lib/api/v1/openapi.json');
  mkdirSync(dirname(spec), { recursive: true });
  mkdirSync(join(root, 'apps/web/scripts'), { recursive: true });
  assert.ok(
    existsSync(join(REPO_ROOT, 'apps/web/node_modules/.bin/tsx')),
    'the real renderer requires the installed repository tsx'
  );
  symlinkSync(
    join(REPO_ROOT, 'apps/web/node_modules'),
    join(root, 'apps/web/node_modules'),
    'dir'
  );
  writeFileSync(join(root, '.gitignore'), 'node_modules\n');
  writeFileSync(join(root, 'package.json'), '{"type":"module"}\n');
  writeFileSync(
    join(root, 'apps/web/scripts/render-public-openapi.ts'),
    'import { readFileSync } from "node:fs";\n' +
      'process.stdout.write(readFileSync(new URL("../lib/api/v1/openapi.json", import.meta.url), "utf8"));\n'
  );
  writeFileSync(spec, BASE_DOCUMENT);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'OpenAPI fixture');
  git('config', 'user.email', 'openapi@example.invalid');
  git('add', '.');
  git('commit', '-qm', 'committed public contract');
  git('switch', '-qc', 'source-head');
  writeFileSync(join(root, 'feature.txt'), 'source PR\n');
  git('add', '.');
  git('commit', '-qm', 'source head');
  return { root, git, spec, head: git('rev-parse', 'HEAD') };
}

const MERGED_COMPARISON = {
  code: 0,
  ref: 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2',
  mode: 'merged-tree',
};

test('a merged tree compares against the commit that was merged, not the fork point', t => {
  const fixture = specRepository(t);
  // The base advances with a contract change of its own while the PR is open.
  fixture.git('switch', '-q', 'main');
  writeFileSync(fixture.spec, breakingDocument());
  fixture.git('add', '.');
  fixture.git('commit', '-qm', 'base contract advances');
  const baseTip = fixture.git('rev-parse', 'HEAD');
  fixture.git('switch', '-q', 'source-head');
  fixture.git('merge', '--no-commit', '--no-ff', 'main');

  const merged = resolveComparisonBase(fixture.root, 'main');
  assert.ok(merged.code === 0, merged.code === 1 ? merged.error : undefined);
  assert.equal(merged.mode, 'merged-tree');
  assert.equal(merged.ref, baseTip);
  assert.deepEqual(
    changedFilesSince(fixture.root, 'main', merged),
    ['feature.txt'],
    'the base contract change belongs to the base, not to this head'
  );

  // A standalone checkout has no merge in progress and keeps the fork point.
  fixture.git('merge', '--abort');
  const standalone = resolveComparisonBase(fixture.root, 'main');
  assert.ok(
    standalone.code === 0,
    standalone.code === 1 ? standalone.error : undefined
  );
  assert.equal(standalone.mode, 'merge-base');
  assert.notEqual(standalone.ref, baseTip);
});

test('a committed merge compares against the base parent it contains', t => {
  const fixture = specRepository(t);
  fixture.git('switch', '-q', 'main');
  writeFileSync(fixture.spec, breakingDocument());
  fixture.git('add', '.');
  fixture.git('commit', '-qm', 'base contract advances');
  const baseTip = fixture.git('rev-parse', 'HEAD');
  fixture.git('switch', '-q', 'source-head');
  fixture.git('merge', '--no-commit', '--no-ff', 'main');
  fixture.git('commit', '-qm', 'merge the base');

  const comparison = resolveComparisonBase(fixture.root, 'main');
  assert.equal(
    comparison.code,
    0,
    comparison.code === 1 ? comparison.error : undefined
  );
  assert.equal(comparison.mode, 'merged-tree');
  assert.equal(comparison.ref, baseTip);
  assert.deepEqual(changedFilesSince(fixture.root, 'main', comparison), [
    'feature.txt',
  ]);
});

test('a stale base ref is refused unless the guard lane names the merge', t => {
  const fixture = specRepository(t);
  const forkPoint = fixture.git('rev-parse', 'main');
  fixture.git('switch', '-q', 'main');
  writeFileSync(fixture.spec, breakingDocument());
  fixture.git('add', '.');
  fixture.git('commit', '-qm', 'base contract advances');
  const baseTip = fixture.git('rev-parse', 'HEAD');
  fixture.git('switch', '-q', 'source-head');
  fixture.git('merge', '--no-commit', '--no-ff', 'main');

  // A base ref that never saw the merged commit cannot vouch for it.
  const stale = resolveComparisonBase(fixture.root, forkPoint);
  assert.equal(stale.code, 1);
  assert.match(stale.error, /refusing to compare against it/);

  // The lane's own trusted ref can, because the lane chose the merge.
  const trusted = resolveComparisonBase(fixture.root, forkPoint, {
    trustedRef: 'main',
  });
  assert.equal(trusted.code, 0, trusted.code === 1 ? trusted.error : undefined);
  assert.equal(trusted.ref, baseTip);
});

test('merged-tree provenance that cannot be named fails closed', t => {
  const fixture = specRepository(t);
  fixture.git('switch', '-q', '--orphan', 'unrelated');
  writeFileSync(join(fixture.root, 'unrelated.txt'), 'not on main\n');
  fixture.git('add', '.');
  fixture.git('commit', '-qm', 'unrelated history');
  fixture.git('switch', '-q', 'source-head');
  fixture.git(
    'merge',
    '--no-commit',
    '--no-ff',
    '--allow-unrelated-histories',
    'unrelated'
  );

  const foreign = resolveComparisonBase(fixture.root, 'main');
  assert.equal(foreign.code, 1);
  assert.match(
    foreign.error,
    /neither on main nor the guard lane's trusted ref/
  );

  const unnamed = resolveComparisonBase(fixture.root, 'no-such-base');
  assert.equal(unnamed.code, 1);
  assert.match(
    unnamed.error,
    /neither on no-such-base nor the guard lane's trusted ref/
  );
});

test('a base-only contract change does not fail the merged tree', () => {
  const emitted = [];
  let seenRef = null;
  const baseOnly = breakingDocument();
  const result = checkOasdiffBreakingChange({
    eventName: 'pull_request',
    body: null,
    comparison: MERGED_COMPARISON,
    changed: ['apps/web/lib/api/v1/openapi.ts'],
    renderHead: () => ({ code: 0, document: baseOnly }),
    renderBase: (ref, comparison) => {
      seenRef = comparison?.ref ?? ref;
      return { code: 0, document: baseOnly };
    },
    ensureBinary: () => ({ code: 0, binary: 'fixture-oasdiff' }),
    diff: () => ({ code: 0, stdout: '', stderr: '' }),
    emit: line => emitted.push(line),
  });
  assert.equal(result.code, 0, result.reason);
  assert.equal(seenRef, MERGED_COMPARISON.ref);
  assert.match(emitted.join('\n'), /merged-tree baseline b2b2b2b2b2b2/);
});

test('a true PR-side break still fails with a base-only change on the tree', () => {
  const emitted = [];
  const result = checkOasdiffBreakingChange({
    eventName: 'pull_request',
    body: null,
    comparison: MERGED_COMPARISON,
    changed: ['apps/web/lib/api/v1/openapi.ts'],
    renderHead: () => ({ code: 0, document: breakingDocument() }),
    renderBase: () => ({ code: 0, document: BASE_DOCUMENT }),
    ensureBinary: () => ({ code: 0, binary: 'fixture-oasdiff' }),
    diff: () => ({
      code: 1,
      stdout: BREAKING_ANNOTATIONS.join('\n'),
      stderr: '',
    }),
    emit: line => emitted.push(line),
  });
  assert.equal(result.code, 1);
  assert.match(result.reason, /without an api-breaking marker/);

  const marked = checkOasdiffBreakingChange({
    eventName: 'pull_request',
    body: 'api-breaking: followers becomes a string handle in v2',
    comparison: MERGED_COMPARISON,
    changed: ['apps/web/lib/api/v1/openapi.ts'],
    renderHead: () => ({ code: 0, document: breakingDocument() }),
    renderBase: () => ({ code: 0, document: BASE_DOCUMENT }),
    ensureBinary: () => ({ code: 0, binary: 'fixture-oasdiff' }),
    diff: () => ({
      code: 1,
      stdout: BREAKING_ANNOTATIONS.join('\n'),
      stderr: '',
    }),
    emit: () => {},
  });
  assert.equal(marked.code, 0, marked.reason);
  assert.match(marked.reason, /accepted by marker/);
});

test('an unresolvable comparison fails closed before rendering', () => {
  let rendered = false;
  const result = checkOasdiffBreakingChange({
    eventName: 'pull_request',
    body: null,
    comparison: { code: 1, error: 'merged commit abc is not on main' },
    renderHead: () => {
      rendered = true;
      return { code: 0, document: BASE_DOCUMENT };
    },
    ensureBinary: () => ({ code: 0, binary: 'fixture-oasdiff' }),
    emit: () => {},
  });
  assert.equal(result.code, 1);
  assert.match(result.reason, /failing closed/);
  assert.equal(rendered, false);
});

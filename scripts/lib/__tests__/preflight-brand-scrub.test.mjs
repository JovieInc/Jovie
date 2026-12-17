import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { changedFiles } from '../git-base-ref.mjs';
import {
  brandScrubCheck,
  brandScrubPaths,
  SCRUBBER,
} from '../preflight-brand-scrub.mjs';

const root = resolve(import.meta.dirname, '../../..');
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
);

/** @param {import('node:test').TestContext} t @param {Record<string,string>} tree */
function fixture(t, tree) {
  const dir = mkdtempSync(join(tmpdir(), 'preflight-brand-scrub-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return dir;
}

test('selects the existing paths the Source Validation brand scrub scans', t => {
  const scanned = [
    'canon/RELEASE_LOOP.md',
    'apps/docs/page.mdx',
    'notes.txt',
    'docs/diagram.svg',
  ];
  const skipped = [
    'node_modules/pkg/README.md',
    '.cache/x.md',
    'drizzle/migrations/meta.txt',
    'apps/web/lib/a.ts',
  ];
  const dir = fixture(
    t,
    Object.fromEntries([...scanned, ...skipped].map(p => [p, 'x\n']))
  );
  assert.deepEqual(
    brandScrubPaths(
      dir,
      [...scanned, ...skipped, 'docs/plans/deleted.md'].map(filename => ({
        filename,
      }))
    ),
    scanned
  );
});

test('builds a quoted command only when the repo has a scrubber', t => {
  const dir = fixture(t, { "it's.md": 'x\n', 'a.ts': 'x\n' });
  assert.equal(brandScrubCheck(dir, [{ filename: "it's.md" }]), null);
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, SCRUBBER), '');
  assert.equal(brandScrubCheck(dir, [{ filename: 'a.ts' }]), null);
  const check = brandScrubCheck(dir, [{ filename: "it's.md" }]);
  assert.equal(check?.id, 'brand-scrub');
  assert.match(
    check?.command ?? '',
    /^python3 scripts\/brand-scrub\.py -- 'it'\\''s\.md'$/
  );
});

/** @type {Array<[string, string, number, RegExp]>} */
const scenarios = [
  ['clean', '# Release loop\n', 0, /brand-scrub: OK — 1 file\(s\) checked/],
  [
    'competitor',
    '# Release loop\nBenchmarked against DistroKid.\n',
    1,
    /\[competitor_brand\] canon\/RELEASE_LOOP\.md:2 — competitor brand 'DistroKid'/,
  ],
];

for (const [label, document, expectedStatus, expectedMessage] of scenarios) {
  test(`a changed ${label} doc exits ${expectedStatus} in preflight`, t => {
    const work = fixture(t, { 'docs/plans/old.md': '# Old\n' });
    const git = (/** @type {string[]} */ ...args) =>
      execFileSync('git', args, { cwd: work, env, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    mkdirSync(join(work, 'scripts'));
    copyFileSync(join(root, SCRUBBER), join(work, SCRUBBER));
    git('add', '.');
    git('commit', '-qm', 'base');
    git('switch', '-qc', 'pr');
    git('rm', '-q', 'docs/plans/old.md');
    git('commit', '-qm', 'remove a strategy doc');
    mkdirSync(join(work, 'canon'));
    writeFileSync(join(work, 'canon/RELEASE_LOOP.md'), document);

    const check = brandScrubCheck(work, changedFiles(work, 'main').files);
    assert.ok(check);
    const result = spawnSync('bash', ['-c', check.command], {
      cwd: work,
      encoding: 'utf8',
      env,
    });
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expectedStatus, output);
    assert.match(output, expectedMessage);
  });
}

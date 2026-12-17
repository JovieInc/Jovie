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
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { changedFiles } from '../git-base-ref.mjs';
import { brandScrubCheck, brandScrubPaths } from '../preflight-brand-scrub.mjs';

const root = resolve(import.meta.dirname, '../../..');
const scrubber = 'scripts/brand-scrub.py';
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
);

test('selects the paths the Source Validation brand scrub scans', () => {
  assert.deepEqual(
    brandScrubPaths([
      { filename: 'canon/RELEASE_LOOP.md', status: 'added' },
      { filename: 'apps/docs/page.mdx', status: 'modified' },
      { filename: 'notes.txt', status: 'renamed' },
      { filename: 'docs/diagram.svg', status: 'modified' },
      { filename: 'docs/old.md', status: 'removed' },
      { filename: 'node_modules/pkg/README.md', status: 'added' },
      { filename: '.cache/x.md', status: 'added' },
      { filename: 'drizzle/migrations/meta.txt', status: 'added' },
      { filename: 'apps/web/lib/a.ts', status: 'modified' },
    ]),
    [
      'canon/RELEASE_LOOP.md',
      'apps/docs/page.mdx',
      'notes.txt',
      'docs/diagram.svg',
    ]
  );
  assert.equal(
    brandScrubCheck([{ filename: 'apps/web/lib/a.ts', status: 'modified' }]),
    null
  );
  const check = brandScrubCheck([{ filename: "it's.md", status: 'added' }]);
  assert.equal(check?.id, 'brand-scrub');
  assert.match(
    check?.command ?? '',
    /^python3 scripts\/brand-scrub\.py -- 'it'\\''s\.md'$/
  );
});

/** @type {Array<[string, string, number, RegExp]>} */
const scenarios = [
  ['clean', '# Release loop\n', 0, /brand-scrub: OK/],
  [
    'competitor',
    '# Release loop\nBenchmarked against DistroKid.\n',
    1,
    /competitor brand 'DistroKid'/,
  ],
];

for (const [label, document, expectedStatus, expectedMessage] of scenarios) {
  test(`a changed ${label} doc exits ${expectedStatus} in preflight`, t => {
    const work = mkdtempSync(join(tmpdir(), 'preflight-brand-scrub-'));
    t.after(() => rmSync(work, { recursive: true, force: true }));
    const git = (/** @type {string[]} */ ...args) =>
      execFileSync('git', args, { cwd: work, env, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    mkdirSync(join(work, 'scripts'));
    mkdirSync(join(work, 'canon'));
    copyFileSync(join(root, scrubber), join(work, scrubber));
    writeFileSync(join(work, 'canon/OLD.md'), '# Old\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    git('switch', '-qc', 'pr');
    git('rm', '-q', 'canon/OLD.md');
    git('commit', '-qm', 'remove a doc');
    mkdirSync(join(work, 'canon'), { recursive: true });
    writeFileSync(join(work, 'canon/RELEASE_LOOP.md'), document);

    const check = brandScrubCheck(changedFiles(work, 'main').files);
    assert.ok(check);
    const result = spawnSync('bash', ['-c', check.command], {
      cwd: work,
      encoding: 'utf8',
      env,
    });
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expectedStatus, output);
    assert.match(output, expectedMessage);
    assert.match(
      output,
      label === 'clean' ? /1 file\(s\) checked/ : /RELEASE_LOOP\.md:2/
    );
  });
}

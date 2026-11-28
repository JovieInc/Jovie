import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  compare,
  deadRefs,
  main,
  referencesIn,
  scan,
} from './dead-doc-paths.mjs';

const repo = files => {
  const root = mkdtempSync(join(tmpdir(), 'dead-doc-paths-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
};

test('references: links and backticked paths, minus urls, anchors, globs, placeholders', () => {
  assert.deepEqual(
    referencesIn(
      'See [a](./a.md#x), [web](https://x.dev/a.md), [top](#h), `lib/b.ts`, `src/*.ts`, `MyComponent/x.tsx`, `node_modules/next/AGENTS.md`.'
    ).map(r => r.target),
    ['./a.md', 'lib/b.ts']
  );
});

test('deliberate red: a doc naming a missing path is dead; app-relative and doc-relative paths resolve', () => {
  const root = repo({
    'docs/guide.md':
      '[ok](../apps/web/lib/a.ts) `lib/a.ts` `apps/web/lib/a.ts` [gone](./old.md) `lib/removed.ts`',
    'apps/web/lib/a.ts': '',
  });
  assert.deepEqual(deadRefs(root, 'docs/guide.md', 'x'), []);
  assert.deepEqual(scan(root), { 'docs/guide.md': 2 });
});

test('ratchet: growth fails, staying or shrinking passes', () => {
  assert.deepEqual(compare({ 'a.md': 2 }, { 'a.md': 2 }), []);
  assert.deepEqual(compare({ 'a.md': 1 }, { 'a.md': 2 }), []);
  assert.deepEqual(compare({ 'a.md': 3, 'b.md': 1 }, { 'a.md': 2 }), [
    { file: 'a.md', now: 3, allowed: 2 },
    { file: 'b.md', now: 1, allowed: 0 },
  ]);
});

test('main exits 1 when a doc gains a dead path, 0 after --write', () => {
  const root = repo({ 'docs/x.md': '`lib/missing.ts`', 'base.json': '{}' });
  const baselinePath = join(root, 'base.json');
  const silence = stream => {
    const write = stream.write;
    stream.write = () => true;
    return () => (stream.write = write);
  };
  const restoreErr = silence(process.stderr);
  const restoreOut = silence(process.stdout);
  try {
    assert.equal(main([], { root, baselinePath }), 1);
    assert.equal(main(['--write'], { root, baselinePath }), 0);
    assert.equal(main([], { root, baselinePath }), 0);
  } finally {
    restoreErr();
    restoreOut();
  }
});

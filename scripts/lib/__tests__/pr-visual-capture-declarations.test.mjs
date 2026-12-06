// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadCaptureDeclarations } from '../../../.github/scripts/pr-visual-capture-declarations.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

// One test covers every declaration, so a new surface needs only its own
// visual-capture.json entry and no edit to a shared routing test.
const declared = loadCaptureDeclarations();

test('every declared file captures exactly the routes it declares', () => {
  assert.ok(declared.routes.size > 0);
  for (const [file, { routes, requiredState }] of declared.routes) {
    const result = routeChangedFiles([file]);
    assert.deepEqual(
      result.routes,
      [...routes].sort((a, b) => a.localeCompare(b)),
      `${file} (${declared.declaredIn.get(file)})`
    );
    if (requiredState)
      assert.deepEqual(
        result.missingCoverage,
        [{ file, reason: 'missing-state-producer', requiredState }],
        file
      );
    else assert.equal(result.review_status, 'advisory', file);
  }
});

test('every file declared as rendering nothing skips visual review', () => {
  assert.ok(declared.nonRendering.size > 0);
  for (const file of declared.nonRendering)
    assert.deepEqual(
      routeChangedFiles([file]),
      {
        shouldReview: false,
        routes: [],
        reason: 'no-ui-change',
        review_status: 'skipped',
      },
      `${file} (${declared.declaredIn.get(file)})`
    );
});

test('malformed or missing declarations fail loudly', t => {
  const root = mkdtempSync(join(tmpdir(), 'visual-capture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (dir, doc) => {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(
      join(root, dir, 'visual-capture.json'),
      typeof doc === 'string' ? doc : JSON.stringify(doc)
    );
  };
  assert.throws(() => loadCaptureDeclarations(root), /No visual-capture\.json/);

  write('a', { 'page.tsx': { routes: ['/a'], why: 'Renders /a.' } });
  write('a/b', { 'data.ts': { none: 'Returns data only.' } });
  const ok = loadCaptureDeclarations(root);
  assert.deepEqual(ok.routes.get('a/page.tsx'), {
    routes: ['/a'],
    requiredState: undefined,
  });
  assert.ok(ok.nonRendering.has('a/b/data.ts'));

  /** @type {Array<[unknown, RegExp]>} */
  const bad = [
    ['{', /not valid JSON/],
    [[], /must be an object/],
    [{ 'x.ts': { routes: ['/a'] } }, /needs a "why"/],
    [{ 'x.ts': { routes: [], why: 'w' } }, /non-empty list/],
    [{ 'x.ts': { routes: ['a'], why: 'w' } }, /must start with \//],
    [{ 'x.ts': { routes: ['/a', '/a'], why: 'w' } }, /repeats a route/],
    [{ 'x.ts': { routes: ['/a'], none: 'n', why: 'w' } }, /exactly one/],
    [{ 'x.ts': { why: 'w' } }, /exactly one/],
    [{ 'x.ts': { none: '' } }, /renders nothing/],
    [{ 'x.ts': { none: 'n', why: 'w' } }, /takes no other key/],
    [{ 'x.ts': { routes: ['/a'], why: 'w', owner: 'me' } }, /unknown key/],
    [{ 'sub/x.ts': { none: 'n' } }, /file name in this directory/],
  ];
  for (const [doc, error] of bad) {
    write('c', doc);
    assert.throws(() => loadCaptureDeclarations(root), error);
  }
});

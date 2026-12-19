import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from './fixtures/marketing-duplication/cases.mjs';
import {
  detect,
  inScope,
  MARKETING_BASELINE_PATH,
  normalizeCopy,
  runEval,
  runMarketingDuplication,
} from './marketing-duplication.mjs';

test('eval corpus: shared sections pass, copied sections and copy fail', () => {
  assert.ok(cases.some(c => c.id.startsWith('good/')));
  assert.ok(cases.some(c => c.id.startsWith('bad/')));
  assert.deepEqual(runEval(cases), []);
});

for (const c of cases)
  test(`eval case ${c.id}`, () => {
    const { found } = detect(Object.keys(c.files), p => c.files[p]);
    assert.equal(
      Object.keys(found['marketing-sections']).length > 0,
      c.expect.sections,
      `${c.note} (sections)`
    );
    assert.equal(
      Object.keys(found['marketing-copy']).length > 0,
      c.expect.copy,
      `${c.note} (copy)`
    );
  });

test('the eval reports a case whose expectation the detector misses', () => {
  const blind = cases.map(c => ({
    ...c,
    expect: { sections: !c.expect.sections, copy: c.expect.copy },
  }));
  assert.ok(runEval(blind).length > 0);
});

test('scope covers the four marketing trees and skips tests and stories', () => {
  assert.ok(inScope('apps/web/app/(marketing)/about/page.tsx'));
  assert.ok(inScope('apps/web/app/(home)/page.tsx'));
  assert.ok(inScope('apps/web/components/marketing/Hero.tsx'));
  assert.ok(inScope('apps/web/components/homepage/data.ts'));
  assert.ok(!inScope('apps/web/components/marketing/Hero.test.tsx'));
  assert.ok(!inScope('apps/web/components/marketing/Hero.stories.tsx'));
  assert.ok(!inScope('apps/web/components/marketing/hero.css'));
  assert.ok(!inScope('apps/web/app/app/page.tsx'));
});

test('copy normalization folds case and punctuation and ignores short or class strings', () => {
  assert.equal(
    normalizeCopy('Release  music, without the busywork!'),
    normalizeCopy('release music without the BUSYWORK')
  );
  assert.equal(normalizeCopy('Get started'), null);
  assert.equal(
    normalizeCopy('flex items-center gap-2 text-sm md:text-base'),
    null
  );
});

const pageA = cases.find(c => c.id === 'bad/copied-section-reworded').files;
const [fileA, fileB] = Object.keys(pageA);

function run(files, ledger, args = []) {
  const store = {
    ...files,
    [MARKETING_BASELINE_PATH]: JSON.stringify({ ledger }),
  };
  const written = {};
  const logs = [];
  const orig = { log: console.log, error: console.error };
  console.log = (...a) => logs.push(a.join(' '));
  console.error = (...a) => logs.push(a.join(' '));
  return runMarketingDuplication({
    args: new Set(args),
    files: Object.keys(files),
    read: p => store[p] ?? '',
    write: (p, text) => {
      written[p] = JSON.parse(text);
    },
  })
    .then(code => ({ code, written, logs }))
    .finally(() => Object.assign(console, orig));
}

test('ratchet: a new copied section fails against an empty ledger', async () => {
  const { code, logs } = await run(pageA, {});
  assert.equal(code, 1);
  assert.ok(logs.some(l => l.includes(fileA) && l.includes('Overlaps')));
});

test('ratchet: baselined duplication passes, and --write only shrinks', async () => {
  const { found } = detect([fileA, fileB], p => pageA[p]);
  assert.equal((await run(pageA, found)).code, 0);
  const grown = {
    ...found,
    'marketing-sections': { ...found['marketing-sections'], 'gone.tsx': 9 },
  };
  const { code, written } = await run(pageA, grown, ['--write']);
  assert.equal(code, 0);
  assert.deepEqual(
    written[MARKETING_BASELINE_PATH].ledger['marketing-sections'],
    found['marketing-sections']
  );
});

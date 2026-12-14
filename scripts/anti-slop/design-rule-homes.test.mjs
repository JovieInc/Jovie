import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { compare, hitsIn, main, scan } from './design-rule-homes.mjs';

const repo = (files, links = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'design-rule-homes-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  for (const [rel, target] of Object.entries(links)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    symlinkSync(target, join(root, rel));
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
};

test('the shared design resolver and both reviews allow static designs', () => {
  for (const file of [
    'scripts/resolvers/design.ts',
    'design-review/SKILL.md',
    'plan-design-review/SKILL.md',
  ]) {
    const source = readFileSync(
      new URL(`../../.agents/skills/gstack/${file}`, import.meta.url),
      'utf8'
    );
    assert.match(source, /packages\/ui\/theme\/motion-policy\.ts/u, file);
    assert.doesNotMatch(
      source,
      /\d-\d intentional (motions|animations)/iu,
      file
    );
  }
});

test('flags restated or stale rules outside their home', () => {
  const topics = hitsIn(
    'docs/x.md',
    [
      'Accent is #11AFFF.',
      'Pen is the master design canvas.',
      'App text uses 13px as the default.',
      'Cards use fully rounded corners.',
      'Grid lines stay felt.',
      'Motion: 2-3 intentional motions minimum',
    ].join('\n')
  ).map(h => h.topic);
  assert.deepEqual(topics.sort(), [
    'accent-hex',
    'app-default-13px',
    'fully-rounded-media',
    'grid-lines-allowed',
    'motion-minimum',
    'pen-master',
  ]);
});

test('homes may state the rule, and negations are not copies', () => {
  assert.deepEqual(
    hitsIn('DESIGN.md', 'Accent #11AFFF; Pen is the master canvas.'),
    []
  );
  assert.deepEqual(
    hitsIn(
      'docs/x.md',
      'Cards are never fully rounded. Felt, with no grid lines.'
    ),
    []
  );
});

test('ratchet: a new hit fails, a removed one only lowers the baseline', () => {
  assert.deepEqual(
    compare({ 'a.md': { 'accent-hex': 2 } }, { 'a.md': { 'accent-hex': 2 } }),
    []
  );
  assert.equal(
    compare({ 'a.md': { 'accent-hex': 3 } }, { 'a.md': { 'accent-hex': 2 } })
      .length,
    1
  );
  assert.equal(compare({ 'b.md': { 'pen-master': 1 } }, {}).length, 1);
});

test('main writes a baseline, then fails only on growth; symlinks count once', () => {
  const root = repo(
    { 'docs/a.md': 'Accent #11AFFF.\n', 'src/x.ts': '// #11AFFF\n' },
    { '.claude/skills/a.md': '../../docs/a.md' }
  );
  const baselinePath = join(root, 'baseline.json');
  assert.equal(main(['--write'], { root, baselinePath }), 0);
  assert.deepEqual(JSON.parse(readFileSync(baselinePath, 'utf8')), {
    'docs/a.md': { 'accent-hex': 1 },
  });
  assert.deepEqual(Object.keys(scan(root)), ['docs/a.md']);
  writeFileSync(join(root, 'docs/a.md'), 'Accent #11AFFF.\nAlso #A789F0.\n');
  assert.equal(main([], { root, baselinePath }), 1);
});

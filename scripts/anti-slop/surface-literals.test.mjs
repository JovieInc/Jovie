import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { LEGACY_PATH, REGISTRY_PATH, REPO_ROOT } from './lib.mjs';
import { runValidate } from './run.mjs';
import { findingsFor, surfaceLiteralErrors } from './surface-literals.mjs';

// Seeded-break proof (audit 2026-11-28, seeds s07b and s06b): copy typed into
// a page <p> passed anti-slop and the copy gate. These seed exactly those.
const PAGE = 'apps/web/app/(marketing)/integrations/page.tsx';
const BASELINE = 'scripts/anti-slop/surface-literals.baseline.json';
const S07B = `      <p className='text-secondary'>
        Unlock the power of your music — a seamless, game-changing experience.
      </p>
`;
const S06B = `      <p className='text-secondary'>
        Start your 14-day free trial. No credit card required.
      </p>
`;
const page = seed =>
  `export default function Page() {\n  return (\n    <main>\n      <h1>Integrations</h1>\n${seed}    </main>\n  );\n}\n`;

const put = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const repo = (source, baseline) => {
  const root = mkdtempSync(join(tmpdir(), 'surface-literals-'));
  put(root, LEGACY_PATH, JSON.stringify({ files: [] }));
  put(
    root,
    REGISTRY_PATH,
    readFileSync(join(REPO_ROOT, REGISTRY_PATH), 'utf8')
  );
  put(root, PAGE, source);
  if (baseline) put(root, BASELINE, JSON.stringify(baseline));
  // validate() lists tracked prose files, so the fixture is a real git tree.
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
};

test('a clean page raises nothing', () => {
  assert.deepEqual(surfaceLiteralErrors(repo(page(''))), []);
});

test('s07b: em dash and stock slop in a page <p> fail', () => {
  const errors = surfaceLiteralErrors(repo(page(S07B)));
  const joined = errors.join('\n');
  assert.match(joined, /em-dash/);
  assert.match(joined, /marketing-hype/);
  assert.match(joined, /corporate-verb/);
});

test('s06b: a hand-written trial and no-card claim in a page <p> fails', () => {
  const errors = surfaceLiteralErrors(repo(page(S06B)));
  assert.match(errors.join('\n'), /hand-written-offer-claim/);
});

test('validate (the CI entry point) fails on both seeds', () => {
  for (const seed of [S07B, S06B]) {
    const { errors } = runValidate(repo(page(seed)));
    assert.ok(
      errors.some(e => e.startsWith('surface-literals ')),
      errors.join('\n')
    );
  }
});

test('a baselined finding passes but a new one in the same file does not', () => {
  const baseline = { [`${PAGE}|em-dash`]: 1 };
  const one = page(`      <p>Plain words — that is all.</p>\n`);
  assert.deepEqual(surfaceLiteralErrors(repo(one, baseline)), []);
  const two = page(
    `      <p>Plain words — that is all.</p>\n      <p>More words — still plain.</p>\n`
  );
  assert.equal(surfaceLiteralErrors(repo(two, baseline)).length, 1);
});

test('tests and stories are not scanned; components are', () => {
  assert.deepEqual(
    findingsFor('apps/web/components/a.test.tsx', page(S07B)),
    []
  );
  assert.ok(
    findingsFor('apps/web/components/dashboard/A.tsx', page(S07B)).length
  );
});

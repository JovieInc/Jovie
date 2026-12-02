import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  main,
  parseAddedLines,
  RULES,
  scanAddedLines,
  scanRange,
} from './docs-first.mjs';

const ALL_DEPS = new Set([
  '@tanstack/react-pacer',
  '@tanstack/react-query',
  'lodash-es',
  'date-fns',
]);
const one = (file, lines) =>
  new Map([[file, lines.map((text, i) => ({ line: i + 1, text }))]]);
const rulesHit = (file, lines, deps = ALL_DEPS, opts) =>
  scanAddedLines(one(file, lines), deps, opts).map(hit => hit.rule);

// Deliberate red: each seeded reimplementation must fire its own rule.
const RED = {
  debounce: ['export function debounce(fn, ms) {'],
  'effect-fetch': [
    'useEffect(() => {',
    "  fetch('/api/me').then(r => r.json()).then(setMe);",
  ],
  'deep-equal': ['const deepEqual = (a, b) => {'],
  'json-clone': ['const copy = JSON.parse(JSON.stringify(state));'],
  'random-id': ['const id = Math.random().toString(36).slice(2);'],
  'timeout-abort': ['const t = setTimeout(() => controller.abort(), 5000);'],
  'date-format': ['const m = String(d.getMonth() + 1).padStart(2, "0");'],
};

test('every rule has a seeded red example that fires', () => {
  assert.deepEqual(Object.keys(RED).sort(), RULES.map(r => r.id).sort());
  for (const [rule, lines] of Object.entries(RED))
    assert.deepEqual(
      rulesHit('apps/web/lib/x.tsx', lines),
      [rule],
      `${rule} should fire`
    );
});

test('the library form passes', () => {
  for (const line of [
    'const debounced = useDebouncedCallback(save, { wait: 300 });',
    "const { data } = useQuery({ queryKey: ['me'], queryFn: getMe });",
    'const copy = structuredClone(state);',
    'const id = crypto.randomUUID();',
    'const res = await fetch(url, { signal: AbortSignal.timeout(5000) });',
    "const label = format(date, 'yyyy-MM-dd');",
    "await fetch('/api/track', { method: 'POST' });",
  ])
    assert.deepEqual(rulesHit('apps/web/lib/x.tsx', [line]), [], line);
});

test('library rules only fire when the library is installed', () => {
  assert.deepEqual(rulesHit('a.ts', RED.debounce, new Set()), []);
  assert.deepEqual(rulesHit('a.ts', RED['json-clone'], new Set()), [
    'json-clone',
  ]);
});

test('waivers: same line, line above, PR body', () => {
  assert.deepEqual(
    rulesHit('a.ts', [
      'const id = Math.random().toString(36); // docs-first-ok: non-crypto seed for a visual jitter',
    ]),
    []
  );
  assert.deepEqual(
    rulesHit('a.ts', [
      '// docs-first-ok: lodash isEqual treats NaN keys differently; we need SameValue',
      'function deepEqual(a, b) {',
    ]),
    []
  );
  assert.deepEqual(
    rulesHit('a.ts', RED['json-clone'], ALL_DEPS, {
      prBody: 'Docs-first: structuredClone drops class prototypes we rely on',
    }),
    []
  );
  assert.deepEqual(
    rulesHit('a.ts', RED['json-clone'], ALL_DEPS, { prBody: 'Docs-first:' }),
    ['json-clone'],
    'an empty Docs-first line is not a waiver'
  );
});

test('tests, fixtures, comments and non-code files are skipped', () => {
  for (const file of [
    'apps/web/lib/x.test.ts',
    'apps/web/tests/__fixtures__/x.ts',
    'docs/x.md',
    'scripts/anti-slop/docs-first.mjs',
  ])
    assert.deepEqual(rulesHit(file, RED['json-clone']), [], file);
  assert.deepEqual(
    rulesHit('a.ts', ['// JSON.parse(JSON.stringify(x)) is slow']),
    []
  );
});

test('parseAddedLines reads unified=0 hunks', () => {
  const files = parseAddedLines(
    [
      'diff --git a/a.ts b/a.ts',
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -3,0 +4,2 @@',
      '+one',
      '+two',
      '@@ -9 +11 @@',
      '-old',
      '+three',
    ].join('\n')
  );
  assert.deepEqual(files.get('a.ts'), [
    { line: 4, text: 'one' },
    { line: 5, text: 'two' },
    { line: 11, text: 'three' },
  ]);
});

test('seeded PR in a real repo fails, base code is not re-flagged', () => {
  const root = mkdtempSync(join(tmpdir(), 'docs-first-'));
  const run = args =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const put = (rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  run(['init', '-q', '-b', 'main']);
  run(['config', 'user.email', 'ci@example.com']);
  run(['config', 'user.name', 'ci']);
  put(
    'apps/web/package.json',
    JSON.stringify({ dependencies: { '@tanstack/react-pacer': '1' } })
  );
  put(
    'apps/web/lib/old.ts',
    'export const c = JSON.parse(JSON.stringify(x));\n'
  );
  run(['add', '.']);
  run(['commit', '-qm', 'base']);
  const base = run(['rev-parse', 'HEAD']).trim();
  put(
    'apps/web/lib/search.ts',
    'export function debounce(fn, ms) {\n  let t;\n  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };\n}\n'
  );
  run(['add', '.']);
  run(['commit', '-qm', 'add search']);
  const head = run(['rev-parse', 'HEAD']).trim();
  const hits = scanRange({ base, head, root });
  assert.deepEqual(
    hits.map(h => `${h.file}:${h.line}:${h.rule}`),
    ['apps/web/lib/search.ts:1:debounce']
  );
  const stderr = process.stderr.write;
  process.stderr.write = () => true;
  try {
    assert.equal(main([base, head], { root }), 1);
    assert.equal(
      main([base, head], {
        root,
        prBody:
          'Docs-first: pacer is not in this bundle; this file ships to a worker',
      }),
      0
    );
  } finally {
    process.stderr.write = stderr;
  }
});

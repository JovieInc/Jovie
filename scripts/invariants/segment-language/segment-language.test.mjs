import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectSourceGuards } from '../../ci-fast-lanes.mjs';
import {
  checkSegmentLanguage,
  loadConfig,
  readBaseline,
  scanSegmentLanguage,
  violationsInSource,
} from './check.mjs';

const config = loadConfig();

test('flags music words in an in-app string literal', () => {
  const found = violationsInSource(
    "const tip = 'Release your single on Friday';\n",
    'apps/web/components/jovie/Example.tsx',
    config
  );
  assert.ok([...found.keys()].some(id => id.startsWith('release:')));
});

test('ignores identifiers, comments, imports and single words', () => {
  const source = [
    "import { releaseThing } from '@/lib/release thing';",
    '// Release your single on Friday',
    "const a = 'artist-profile';",
    "const b = 'release';",
    "const c = 'Open your profile and review links';",
  ].join('\n');
  assert.equal(violationsInSource(source, 'x.ts', config).size, 0);
});

test('flags multiline template copy while ignoring commented templates', () => {
  const source = [
    '/* const ignored = `',
    'Spotify for artists',
    '`; */',
    'const tip = `',
    'Release your single on Friday',
    '`;',
  ].join('\n');
  const found = violationsInSource(source, 'x.ts', config);
  assert.equal(found.size, 1);
  assert.ok([...found.keys()][0].startsWith('release:'));
});

test('deliberate red: a new untagged segment string fails the ratchet', () => {
  const scanned = scanSegmentLanguage();
  const recorded = readBaseline();
  const planted = {
    ...scanned,
    counts: {
      ...scanned.counts,
      'apps/web/components/jovie/Planted.tsx': { release: 1 },
    },
  };
  const result = checkSegmentLanguage(undefined, {
    scanned: planted,
    recorded,
  });
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0], /Planted\.tsx: 1 untagged "release"/u);
});

test('an extra hit in a baselined file fails', () => {
  const scanned = scanSegmentLanguage();
  const recorded = readBaseline();
  const [file, perTerm] = Object.entries(recorded)[0];
  const [term, allowed] = Object.entries(perTerm)[0];
  const grown = {
    ...scanned,
    counts: {
      ...scanned.counts,
      [file]: { ...scanned.counts[file], [term]: allowed + 1 },
    },
  };
  const result = checkSegmentLanguage(undefined, { scanned: grown, recorded });
  assert.equal(result.failures.length, 1);
  assert.ok(result.failures[0].startsWith(`${file}: ${allowed + 1} untagged`));
});

test('a resolved hit passes without a baseline edit (shrink-only)', () => {
  const scanned = scanSegmentLanguage();
  const recorded = {
    ...readBaseline(),
    'apps/web/lib/chat/Gone.ts': { artist: 2 },
  };
  const result = checkSegmentLanguage(undefined, { scanned, recorded });
  assert.deepEqual(result.failures, []);
  assert.ok(
    result.shrink.some(item => item.path[0] === 'apps/web/lib/chat/Gone.ts')
  );
});

test('live tree matches its baseline', () => {
  const result = checkSegmentLanguage();
  assert.deepEqual(result.failures, []);
});

test('CI selects the guard for shared parsing and ratchet changes', () => {
  for (const path of [
    'scripts/invariants/icp-language/match.mjs',
    'scripts/lib/shrink-only-baseline.mjs',
    'apps/web/components/jovie/JovieChat.tsx',
  ]) {
    for (const event of ['pull_request', 'merge_group', 'push']) {
      const ids = selectSourceGuards(event, [path]).map(guard => guard.id);
      assert.ok(ids.includes('segment-language'), `${event} ${path}`);
    }
  }
});

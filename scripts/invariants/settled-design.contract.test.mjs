import assert from 'node:assert/strict';
import { test } from 'node:test';
import { droppedDesignLines, mustNots, report } from './settled-design.mjs';

const PATH =
  'apps/web/tests/unit/design-system/app-shell-sidebar-chrome-ratchet.test.ts';
const suite = (title, ...lines) =>
  `describe('sidebar', () => {\n  it('${title}', () => {\n    ${lines.join('\n    ')}\n  });\n});\n`;
const file = (before, after, path = PATH) => ({ path, before, after });
const all = () => true;

// #29557, 2026-12-23: the card lost its picture with this line.
const DECK = `expect(css).not.toMatch(
      /\\.sidebar-editorial-deck[\\s\\S]*white-space:\\s*nowrap/
    );`;
// #29970, 2026-12-26: the filled card came back with this one narrowed.
const QUIET = String.raw`expect(cards).not.toMatch(/\.css'|InsetPanel|tone=|bg-|url\(/);`;
const NARROWED = QUIET.replace('(cards)', '(quiet)');

test('stops both changes that undid the What’s new card', () => {
  for (const [before, after] of [
    [
      suite('wraps the deck on two lines', DECK),
      suite('keeps cards quiet', QUIET),
    ],
    [
      suite('keeps cards quiet', QUIET),
      suite('keeps update cards quiet', NARROWED),
    ],
  ]) {
    const dropped = droppedDesignLines([file(before, after)], all);
    assert.equal(dropped.length, 1);
    assert.match(
      report(dropped),
      /change its written rule in the same pull request/
    );
  }
});

test('lets a design change that moves its written rule through', () => {
  const change = file(
    suite('keeps cards quiet', QUIET),
    suite('new design', 'x();')
  );
  const rule = file('old rule', 'new rule', 'docs/design-system/TASTE.md');
  assert.deepEqual(droppedDesignLines([change, rule], all), []);
  const untouched = file('same', 'same', 'docs/design-system/TASTE.md');
  assert.equal(droppedDesignLines([change, untouched], all).length, 1);
});

test('ignores moves, reformatting, additions and removed components', () => {
  const before = suite('keeps cards quiet', QUIET);
  const spread = suite(
    'keeps cards quiet',
    QUIET.replace('.not', '\n      .not')
  );
  assert.deepEqual(droppedDesignLines([file(before, spread)], all), []);
  assert.deepEqual(droppedDesignLines([file(null, before)], all), []);
  const moved = file(
    '',
    before,
    'apps/web/tests/unit/design-system/other.test.ts'
  );
  assert.deepEqual(droppedDesignLines([file(before, null), moved], all), []);
  const gone = suite('off old tokens', "read('components/Gone.tsx');", QUIET);
  assert.deepEqual(
    droppedDesignLines([file(gone, '')], () => false),
    []
  );
  assert.equal(droppedDesignLines([file(gone, '')], all).length, 1);
});

test('only design tests are held to it', () => {
  const before = suite('any', QUIET);
  const other = file(before, '', 'apps/web/lib/billing/price.test.ts');
  assert.deepEqual(droppedDesignLines([other], all), []);
  assert.equal(mustNots(before)[0].title, 'any');
});

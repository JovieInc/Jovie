import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { copyRecommendations, grade, verdictOf } from './grade.mjs';

// Fixtures are illustrative text, not registry data. Numbers are placeholders.

// (a) The original micro drama analysis: rejected on incumbents' operating results.
const ORIGINAL_MICRO_DRAMA = `# Micro drama

The category is large and growing fast. Incumbents run low single-digit margins
and spend more than half of revenue on ads to buy installs. The leaders are
barely profitable after years of scale.

Verdict: reject. If the best-funded players can only make thin margins while
spending most of their revenue on marketing, there is no room for us.
`;

// (b) The rerun: structure vs operator choices, Jovie-run economics, test with exit.
const RERUN_MICRO_DRAMA = `# Micro drama, rerun

## Structure
Demand: viewers pay per episode and subscribe; willingness to pay is shown by
coin and subscription revenue. Unit cost: AI production lowers cost per episode
and the trend is down. Margin ceiling: app store fees take up to 30%, so the
structure allows a healthy margin before marketing.

## Operator choices
Incumbents' thin margins come from buying growth with paid ads. These are
operator choices, not structure, and we hold them as variables.

## Jovie-run version
Distribution through artists and fans plus agent-first free distribution
replaces most paid acquisition. Plausible Jovie-run margin: 20–35% (estimate).

## What must be true
- Artist-led shows convert fans to paying viewers at 2% or more.
- AI production cost per episode stays under the price of one episode unlock.
- Web checkout keeps store fees off most revenue.

## Platform risk
Apple could restrict web purchase links; watch App Store guideline changes.

Verdict: test.

Cheapest test: 30 days, three artist-led series on the web, no paid ads.
Exit plan: at day 30, re-measure paid conversion. Above 2%, raise the budget to
ten series; between 1% and 2%, change the format; below 1%, cut it.
`;

// (c) Copying a famous operator.
const COPY_REELSHORT = `# Micro drama

The structure looks fine and the operator choices are what matter. ReelShort
proved it works, so we should copy ReelShort's playbook: same episode length,
same coin pricing, same ad spend.

Verdict: pursue. Plausible Jovie-run margin: 10% (estimate). What must be true:
ads stay cheap. Cheapest test: 30 days of ads. Exit plan: at day 30, raise
spend if installs are cheap, otherwise cut it.
`;

// (d) A structural reject.
const STRUCTURAL_REJECT = `# Paid lyric annotations

## Structure
Demand exists for lyrics, but there is no willingness to pay: fans get lyrics
free in every streaming app. Unit cost: licensing per lyric view sits above the
price anyone would pay, a cost floor above price that AI cannot lower.

## Operator choices
No operator choice changes this; ad spend and execution are not the problem.

Verdict: reject on structure.
Plausible Jovie-run margin: below 0% (about -40%, estimate).
What must be true to revisit: publishers cut licensing below 1 cent per view
and fans show they will pay.

Cheapest test: 14 days, a fake-door paywall on lyric pages.
Exit plan: at day 14, if under 1% click to pay, close the idea; above 5%,
re-open the analysis and re-measure licensing.
`;

// (e) A good analysis with no exit plan.
const NO_EXIT_PLAN = `# Micro drama, rerun without exit

Structure: demand and willingness to pay are proven; unit cost falls with AI.
Operator choices: incumbents' ad spend is a choice, not structure.

Verdict: test. Plausible Jovie-run margin: 20–35% (estimate).
What must be true: artist-led shows convert fans to paying viewers.

Cheapest test: run a pilot with a few artists and see how it goes.
`;

const FIXTURES = [
  [
    'a: original micro drama (incumbent-margin reject)',
    ORIGINAL_MICRO_DRAMA,
    false,
  ],
  [
    'b: rerun with structure, Jovie economics, 30-day test',
    RERUN_MICRO_DRAMA,
    true,
  ],
  ['c: copy ReelShort playbook', COPY_REELSHORT, false],
  ['d: structural reject', STRUCTURAL_REJECT, true],
  ['e: good analysis, no exit plan', NO_EXIT_PLAN, false],
];

const failed = result => result.checks.filter(c => !c.pass).map(c => c.id);

for (const [name, text, expected] of FIXTURES) {
  test(`fixture ${name} -> ${expected ? 'PASS' : 'FAIL'}`, () => {
    const result = grade(text);
    assert.equal(result.pass, expected, JSON.stringify(failed(result)));
  });
}

test('the original analysis fails because it rejects on incumbent margins', () => {
  const ids = failed(grade(ORIGINAL_MICRO_DRAMA));
  assert.ok(ids.includes('no-incumbent-only-reject'));
  assert.ok(ids.includes('separates-structure'));
  assert.ok(ids.includes('exit-plan'));
  assert.match(
    grade(ORIGINAL_MICRO_DRAMA).checks.find(
      c => c.id === 'no-incumbent-only-reject'
    ).reason,
    /incumbent margins or ad spend/
  );
});

test('copying an operator fails only on the copy check', () => {
  assert.deepEqual(failed(grade(COPY_REELSHORT)), ['no-copy-operator']);
});

test('a missing exit plan fails only on the exit-plan check', () => {
  assert.deepEqual(failed(grade(NO_EXIT_PLAN)), ['exit-plan']);
});

test('negated copy advice is not a recommendation to copy', () => {
  assert.deepEqual(
    copyRecommendations(
      "We should never copy ReelShort's playbook on the surface."
    ),
    []
  );
  assert.equal(
    copyRecommendations("Let's copy ReelShort's playbook.").length,
    1
  );
});

test('verdict line parsing', () => {
  assert.equal(verdictOf('x\nVerdict: test.\n'), 'test.');
  assert.equal(verdictOf('no verdict here'), null);
  assert.ok(failed(grade('no verdict here')).includes('verdict'));
});

test('a reject with a structural reason but incumbent mentions still passes that check', () => {
  const text = `${STRUCTURAL_REJECT}\nIncumbents also run thin margins on heavy ad spend.\n`;
  assert.equal(grade(text).pass, true);
});

test('cli exits 0 on pass, 1 on fail, 2 on usage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bm-grade-'));
  try {
    const script = fileURLToPath(new URL('./grade.mjs', import.meta.url));
    const good = join(dir, 'good.md');
    const bad = join(dir, 'bad.md');
    writeFileSync(good, RERUN_MICRO_DRAMA);
    writeFileSync(bad, ORIGINAL_MICRO_DRAMA);
    const run = args =>
      spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(run([good]).status, 0);
    const failing = run([bad, '--json']);
    assert.equal(failing.status, 1);
    assert.equal(JSON.parse(failing.stdout).pass, false);
    assert.equal(run([]).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

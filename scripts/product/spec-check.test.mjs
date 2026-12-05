import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildReport,
  checkSpec,
  findPlaceholder,
  parseFrontmatter,
  parseScorecard,
  REVIEW_BAR,
  runSpecCheck,
  splitSections,
} from './spec-check.mjs';

const TEMPLATE = readFileSync(
  fileURLToPath(
    new URL('../../docs/product/specs/_TEMPLATE.md', import.meta.url)
  ),
  'utf8'
);

function frontmatter(overrides = {}) {
  const f = {
    status: 'ready',
    linear: 'JOV-101',
    product: 8,
    design: 8,
    benchmark: 7,
    architecture: 9,
    adversarial: 'pass',
    outcome: 'pending',
    ...overrides,
  };
  return [
    '---',
    'spec: smart-link-presave',
    `status: ${f.status}`,
    `linear: ${f.linear}`,
    'bottleneck: activation',
    'loop_version: 1',
    'reviews:',
    `  product: ${f.product}`,
    `  design: ${f.design}`,
    `  benchmark: ${f.benchmark}`,
    `  architecture: ${f.architecture}`,
    `  adversarial: ${f.adversarial}`,
    'prediction:',
    '  metric: presave conversion',
    '  baseline: 4.1% (golden-path funnel, 2026-11-20)',
    '  target: 6%',
    '  measure_by: 2027-01-15',
    `outcome: ${f.outcome}`,
    '---',
  ].join('\n');
}

const BODY = `
# Presave on smart links

## 1. Problem and evidence

Fans who land on an unreleased track have nothing to do.

- direct: 14 feedback items ask for presave (feedback_items, Nov 2026).
- external: Laylo gates drops behind a presave.

## 2. Who and the job

An independent artist two weeks before release wants fans captured early.

## 3. Requirements and acceptance examples

- R1: an unreleased smart link shows a presave action.
- AE1 (R1): Given an unreleased track, when a fan opens the link, then a presave button shows.

## 4. Options considered

- Do nothing: no cost, the drop-off stays.
- Presave button (chosen): smallest change that captures the fan.

## 5. Competitive benchmark

| Product | How they solve it | Source (read on date) | Where we beat or trail |
| --- | --- | --- | --- |
| Laylo | Drop page presave | https://laylo.com, 2026-11-28 | We keep the artist's own page |
| Linktree | No presave | https://linktr.ee, 2026-11-28 | We beat them |

## 6. Design

Empty, loading, error and success states on the existing link page.

## 7. Architecture

Shape A adds a presave table; shape B reuses release reminders. B wins: one owner.

## 8. Done contract

- AE1: \`pnpm --filter @jovie/web exec vitest run tests/unit/presave.test.ts\`

## 9. Prediction and kill rule

By 2027-01-15, if presave conversion has not passed 5%, revert.

## 10. Review log

- design: added the error state (changed the spec).
`;

const READY = `${frontmatter()}\n${BODY}`;
const templateContext = {
  template: { sections: splitSections(parseFrontmatter(TEMPLATE).body) },
};

test('the template parses and passes as a draft', () => {
  assert.deepEqual(checkSpec(TEMPLATE, {}), []);
});

test('a complete ready spec meets the bar', () => {
  assert.deepEqual(
    checkSpec(READY, { slug: 'smart-link-presave', ...templateContext }),
    []
  );
});

test('the file name must match the spec slug', () => {
  assert.match(
    checkSpec(READY, { slug: 'other' }).join('\n'),
    /must equal the file name/
  );
});

test('a review score under the bar blocks ready', () => {
  const errors = checkSpec(
    `${frontmatter({ design: REVIEW_BAR - 1 })}\n${BODY}`,
    {}
  );
  assert.ok(errors.some(e => e.includes('reviews.design')));
});

test('a failed adversarial pass blocks ready but not in-review', () => {
  const failed = `${frontmatter({ adversarial: 'fail' })}\n${BODY}`;
  assert.ok(checkSpec(failed, {}).includes('reviews.adversarial must be pass'));
  const inReview = `${frontmatter({ adversarial: 'fail', status: 'in-review' })}\n${BODY}`;
  assert.deepEqual(checkSpec(inReview, {}), []);
});

test('ready needs a Linear issue', () => {
  const errors = checkSpec(`${frontmatter({ linear: 'later' })}\n${BODY}`, {});
  assert.ok(errors.some(e => e.startsWith('linear must name')));
});

test('evidence needs a direct line', () => {
  const body = BODY.replace('- direct: 14', '- reasoned: 14');
  const errors = checkSpec(`${frontmatter()}\n${body}`, {});
  assert.ok(errors.some(e => e.includes('direct:')));
});

test('one option, one competitor row and no runnable check are each caught', () => {
  const body = BODY.replace('- Do nothing: no cost, the drop-off stays.\n', '')
    .replace(/\| Linktree.*\n/u, '')
    .replace(/- AE1: `.*`/u, '- AE1: open the page and look');
  const errors = checkSpec(`${frontmatter()}\n${body}`, {}).join('\n');
  assert.match(errors, /two options/);
  assert.match(errors, /two competitor rows/);
  assert.match(errors, /runnable check/);
});

test('placeholders and leftover template text are caught', () => {
  const body = BODY.replace(
    'An independent artist two weeks before release wants fans captured early.',
    'The person (artist, DJ, label, fan) and the job they hire Jovie for here.'
  ).replace('Empty, loading', 'TBD: empty, loading');
  const errors = checkSpec(`${frontmatter()}\n${body}`, templateContext).join(
    '\n'
  );
  assert.match(
    errors,
    /section 2 \(Who and the job\) is still the template text/
  );
  assert.match(errors, /section 6 \(Design\) has a placeholder: TBD/);
});

test('placeholders inside code and autolinks are ignored', () => {
  assert.equal(
    findPlaceholder('run `tsc <file>` and see <https://jov.ie>'),
    null
  );
  assert.equal(findPlaceholder('owner is <someone>'), '<someone>');
});

test('headings must keep their numbers and order', () => {
  const body = BODY.replace('## 6. Design', '## 6. Visuals');
  assert.match(
    checkSpec(`${frontmatter()}\n${body}`, {}).join('\n'),
    /section 6 must be/
  );
});

test('outcome stays pending until shipped', () => {
  const errors = checkSpec(`${frontmatter({ outcome: 'hit' })}\n${BODY}`, {});
  assert.ok(errors.some(e => e.startsWith('outcome may leave pending')));
  assert.deepEqual(
    checkSpec(
      `${frontmatter({ outcome: 'hit', status: 'shipped' })}\n${BODY}`,
      {}
    ),
    []
  );
});

test('bad frontmatter and unknown statuses fail closed', () => {
  assert.match(checkSpec('# no frontmatter', {})[0], /missing frontmatter/);
  assert.match(checkSpec('---\nspec: x\n', {})[0], /not closed/);
  assert.match(checkSpec('---\nnot valid\n---\n', {})[0], /not "key: value"/);
  assert.match(
    checkSpec(`${frontmatter({ status: 'done' })}\n`, {})[0],
    /status must be/
  );
});

test('scorecard rows are validated', () => {
  const good = JSON.stringify({
    spec: 'a',
    event: 'gate',
    loop_version: 1,
    at: '2026-11-29',
    rounds: 2,
  });
  const { rows, errors } = parseScorecard(
    [
      good,
      'not json',
      '[]',
      JSON.stringify({
        event: 'nope',
        loop_version: 0,
        at: 'x',
        rounds: -1,
        outcome: 'win',
      }),
    ].join('\n')
  );
  assert.equal(rows.length, 2);
  const text = errors.join('\n');
  for (const piece of [
    'not JSON',
    'must be an object',
    'needs spec',
    'event must be',
    'loop_version',
    'ISO date',
    'rounds',
    'outcome',
  ]) {
    assert.match(text, new RegExp(piece));
  }
});

test('the report scores the loop without failing', () => {
  const specs = [
    {
      slug: 'a',
      data: {
        status: 'shipped',
        outcome: 'hit',
        prediction: { measure_by: '2026-10-01' },
      },
    },
    {
      slug: 'b',
      data: {
        status: 'shipped',
        outcome: 'miss',
        prediction: { measure_by: '2026-10-01' },
      },
    },
    {
      slug: 'c',
      data: {
        status: 'shipped',
        outcome: 'pending',
        prediction: { measure_by: '2026-11-01' },
      },
    },
    { slug: 'd', data: { status: 'draft', outcome: 'pending' } },
  ];
  const rows = [
    { event: 'gate', rounds: 1 },
    { event: 'gate', rounds: 3 },
    { event: 'review' },
  ];
  const report = buildReport(specs, rows, '2026-11-29');
  assert.equal(report.byStatus.shipped, 3);
  assert.equal(report.meanGateRounds, 2);
  assert.equal(report.predictionHitRate, 0.5);
  assert.deepEqual(report.retrosDue, ['c']);
  assert.equal(buildReport([], [], '2026-11-29').predictionHitRate, null);
});

test('runSpecCheck reads a directory end to end', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spec-check-'));
  try {
    writeFileSync(join(dir, '_TEMPLATE.md'), TEMPLATE);
    writeFileSync(join(dir, 'README.md'), '# not a spec');
    writeFileSync(join(dir, 'smart-link-presave.md'), READY);
    writeFileSync(join(dir, 'scorecard.jsonl'), '');
    const ok = runSpecCheck({ dir, today: '2026-11-29' });
    assert.deepEqual(ok.errors, []);
    assert.equal(ok.specCount, 1);

    writeFileSync(join(dir, 'broken.md'), '# nothing');
    rmSync(join(dir, 'scorecard.jsonl'));
    const bad = runSpecCheck({ dir, today: '2026-11-29' }).errors.join('\n');
    assert.match(bad, /broken\.md: missing frontmatter/);
    assert.match(bad, /scorecard\.jsonl is missing/);

    rmSync(join(dir, '_TEMPLATE.md'));
    assert.match(
      runSpecCheck({ dir, today: '2026-11-29' }).errors.join('\n'),
      /_TEMPLATE\.md is missing/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the checked-in specs meet their bar', () => {
  const dir = fileURLToPath(
    new URL('../../docs/product/specs', import.meta.url)
  );
  assert.deepEqual(runSpecCheck({ dir, today: '2026-11-29' }).errors, []);
});

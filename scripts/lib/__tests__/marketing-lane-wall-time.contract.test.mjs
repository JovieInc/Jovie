import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'vitest';
import {
  evaluateMarketingLaneWallTime,
  loadMarketingLaneBarSeconds,
  METRIC_PREFIX,
  marketingLaneBarSeconds,
  parsePathList,
  renderMarketingLaneReport,
} from '../marketing-lane-wall-time.mjs';

const SCRIPT = fileURLToPath(
  new URL('../marketing-lane-wall-time.mjs', import.meta.url)
);
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const read = path => readFileSync(join(REPO, path), 'utf8');

const window = (seconds, surface = 'pr') =>
  evaluateMarketingLaneWallTime({
    surface,
    marketingOnly: true,
    startedAt: '2026-12-19T18:06:00Z',
    finishedAt: new Date(
      Date.parse('2026-12-19T18:06:00Z') + seconds * 1000
    ).toISOString(),
    barSeconds: 180,
  });

describe('marketing-lane bar', () => {
  test('is three minutes, next to the CI duration ratchet', () => {
    assert.equal(loadMarketingLaneBarSeconds(), 180);
  });

  test('rejects a missing or non-positive bar', () => {
    assert.throws(() => marketingLaneBarSeconds({}), /barSeconds/);
    assert.throws(
      () => marketingLaneBarSeconds({ marketingLane: { barSeconds: 0 } }),
      /barSeconds/
    );
    assert.throws(
      () => marketingLaneBarSeconds({ marketingLane: { barSeconds: 1.5 } }),
      /barSeconds/
    );
  });
});

describe('evaluateMarketingLaneWallTime', () => {
  test('a marketing-only run at the bar is within it; one second over is not', () => {
    assert.deepEqual(window(180), {
      schema: 'jovie-marketing-lane-wall-time/v1',
      surface: 'pr',
      applicable: true,
      wallSeconds: 180,
      barSeconds: 180,
      withinBar: true,
    });
    assert.equal(window(181, 'merge_group').withinBar, false);
  });

  test('a shared change is not measured against the marketing bar', () => {
    assert.deepEqual(
      evaluateMarketingLaneWallTime({
        surface: 'merge_group',
        marketingOnly: false,
        startedAt: 'not a time',
        finishedAt: 'not a time',
        barSeconds: 180,
      }),
      {
        schema: 'jovie-marketing-lane-wall-time/v1',
        surface: 'merge_group',
        applicable: false,
      }
    );
  });

  test('rejects unknown surfaces and impossible windows', () => {
    assert.throws(() => window(10, 'push'), /Unknown marketing-lane surface/);
    assert.throws(
      () =>
        evaluateMarketingLaneWallTime({
          surface: 'pr',
          marketingOnly: true,
          startedAt: '2026-12-19T18:10:00Z',
          finishedAt: '2026-12-19T18:00:00Z',
          barSeconds: 180,
        }),
      /Invalid run window/
    );
  });
});

describe('renderMarketingLaneReport', () => {
  test('warns and summarizes only when over the bar', () => {
    const over = renderMarketingLaneReport(window(566));
    assert.ok(over.lines[0].startsWith(`${METRIC_PREFIX} {`));
    assert.match(
      over.lines[1],
      /^::warning title=Marketing lane over its 180s bar::.*566s/
    );
    assert.match(over.summary, /\*\*566s\*\* to PR Ready, over the 180s bar/);

    const within = renderMarketingLaneReport(window(150));
    assert.equal(within.lines.length, 1);
    assert.match(within.summary, /within the 180s bar/);
  });
});

describe('CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'marketing-lane-'));
  const write = (name, paths) => {
    const file = join(dir, name);
    writeFileSync(file, `${paths.join('\n')}\n`);
    return file;
  };
  const run = args =>
    execFileSync(process.execPath, [SCRIPT, ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH },
    });

  test('classify reuses the marketing lane path set, renames included', () => {
    const marketing = write('marketing.txt', [
      'apps/web/components/marketing/storybook/MarketingRecipes.stories.tsx',
      'apps/web/app/(home)/page.tsx',
    ]);
    const shared = write('shared.txt', [
      'apps/web/components/marketing/Hero.tsx',
      'apps/web/lib/auth/session.ts',
    ]);
    assert.equal(
      run(['classify', '--files', marketing]),
      'marketing_only=true\nbar_seconds=180\n'
    );
    assert.equal(
      run(['classify', '--files', shared]),
      'marketing_only=false\nbar_seconds=180\n'
    );
    assert.deepEqual(parsePathList('a\n\n b \n'), ['a', 'b']);
  });

  test('record prints one metric line and the warning for a slow marketing run', () => {
    const out = run([
      'record',
      '--surface',
      'pr',
      '--marketing-only',
      'true',
      '--started-at',
      '2026-12-19T18:06:00Z',
      '--finished-at',
      '2026-12-19T18:16:18Z',
    ]);
    const [metric, warning] = out.trim().split('\n');
    assert.equal(
      JSON.parse(metric.slice(METRIC_PREFIX.length)).wallSeconds,
      618
    );
    assert.match(warning, /^::warning /);
  });
});

describe('workflow wiring', () => {
  test('Source Validation records the PR run from trusted main before fleet evidence', () => {
    const workflow = read('.github/workflows/source-validation.yml');
    const ready = workflow.slice(workflow.indexOf('\n  ready:\n'));
    for (const path of [
      'scripts/lib/marketing-lane-wall-time.mjs',
      'scripts/lib/marketing-fast-track.mjs',
      '.github/ci-harness/duration-ratchet.json',
    ]) {
      assert.ok(
        ready.includes(`            ${path}\n`),
        `main sparse checkout lists ${path}`
      );
    }
    const record = ready.indexOf('- name: Record marketing-lane wall time');
    assert.ok(
      record > 0 &&
        record < ready.indexOf('- name: Require fleet-rule evidence')
    );
    assert.match(ready, /record --surface pr --files/);
  });

  test('the merge group records the combined head after its PR Ready verdict', () => {
    const workflow = read('.github/workflows/ci.yml');
    const paths = workflow.slice(
      workflow.indexOf('\n  ci-path-changes:\n'),
      workflow.indexOf('\n  ci-merge-group-admission:\n')
    );
    assert.match(
      paths,
      /marketing_lane: \$\{\{ steps\.marketing-lane\.outputs\.marketing_only \|\| 'false' \}\}/
    );
    assert.match(paths, /marketing-lane-wall-time\.mjs classify --files/);
    const ready = workflow.slice(
      workflow.indexOf('\n  ci-merge-group-ready:\n'),
      workflow.indexOf('\n  ci-slop-guard:\n')
    );
    const verdict = ready.indexOf('- name: Evaluate combined-head checks');
    const record = ready.indexOf('- name: Record marketing-lane wall time');
    assert.ok(verdict > 0 && record > verdict);
    assert.match(
      ready,
      /needs\.ci-path-changes\.outputs\.marketing_lane == 'true'/
    );
  });
});

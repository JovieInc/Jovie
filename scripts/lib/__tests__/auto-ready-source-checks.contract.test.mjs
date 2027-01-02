import { resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { createGreenSourceController } from './fixtures/green-source-controller.mjs';
import {
  greenChecks,
  GREEN_SOURCE_HEAD as head,
  listed,
  writerBody,
} from './fixtures/green-source-test-helpers.mjs';

const repo = 'JovieInc/Jovie';
const check = id => ({
  id,
  name: 'Migration Guard',
  head_sha: head,
  app: { slug: 'github-actions' },
  status: 'completed',
  conclusion: id === 1 ? 'success' : 'skipped',
  check_suite: { id: id + 10 },
  details_url: `https://github.com/${repo}/actions/runs/${id}/job/${id}`,
  started_at: `2026-12-28T04:0${id}:00Z`,
  completed_at: `2026-12-28T04:0${id}:30Z`,
});
const run = id => ({
  id,
  check_suite_id: id + 10,
  event: 'pull_request',
  path: '.github/workflows/source-validation.yml',
  head_sha: head,
  status: 'completed',
  conclusion: 'success',
  pull_requests: [{ number: 20874, base: { sha: 'b'.repeat(40) } }],
});
const controller = createGreenSourceController({
  repoRoot: resolve(import.meta.dirname, '../../..'),
  head,
  writerBody,
  checks: greenChecks().map(c =>
    c.name === 'Migration Guard'
      ? {
          name: c.name,
          workflow: 'Source Validation',
          state: 'SKIPPED',
          bucket: 'skipping',
          link: check(2).details_url,
        }
      : c
  ),
});
afterAll(() => controller.cleanup());

function replay(checks, runs = [run(2), run(1)], total = checks.length) {
  return controller([listed()], {
    TARGET_PR: '20874',
    TARGET_HEAD: head,
    MISSED_COHORT: '0',
    DRY_RUN: '0',
    SOURCE_PROOF: JSON.stringify({
      [`repos/${repo}/commits/${head}/check-runs?check_name=Migration%20Guard&filter=all&per_page=100`]:
        { total_count: total, check_runs: checks },
      [`repos/${repo}/actions/workflows/source-validation.yml/runs?head_sha=${head}&event=pull_request&per_page=100`]:
        { total_count: runs.length, workflow_runs: runs },
    }),
  });
}

it('rechecks the successful source job hidden by a duplicate skip before ready', async () => {
  const result = await replay([check(2), check(1)]);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('marked #20874 ready');
  expect(result.calls.filter(c => c.includes('check-runs?'))).toHaveLength(2);
  expect(result.calls.filter(c => c.startsWith('pr ready'))).toHaveLength(1);
});

it.each([
  ['skip only', [check(2)]],
  ['other head', [check(2), { ...check(1), head_sha: 'f'.repeat(40) }]],
  ['partial page', [check(2), check(1)], undefined, 3],
  [
    'new failure',
    [{ ...check(3), conclusion: 'failure' }, check(2), check(1)],
    [run(3), run(2), run(1)],
  ],
  [
    'pending',
    [{ ...check(3), status: 'queued' }, check(2), check(1)],
    [run(3), run(2), run(1)],
  ],
  [
    'other PR',
    [check(2), check(1)],
    [run(2), { ...run(1), pull_requests: [{ number: 987 }] }],
  ],
  ['other suite', [check(2), check(1)], [run(2), run(3)]],
  [
    'other source',
    [check(2), check(1)],
    [run(2), { ...run(1), path: 'other' }],
  ],
])('keeps a draft for %s', async (_, checks, runs, total) => {
  const result = await replay(checks, runs, total);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('skip:');
  expect(result.calls.some(c => c.startsWith('pr ready'))).toBe(false);
});

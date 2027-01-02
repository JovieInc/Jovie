import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NOW, prNode } from './__tests__/fixtures/lane-admission-nodes.mjs';
import { automatedCiPr } from './ci-pr-class.mjs';
import { laneHealth, normalizePr } from './lane-admission.mjs';
import { CAP_EXIT, capAdmission, cli, OPEN_PR_CAP } from './open-pr-cap.mjs';

const HEARTBEAT = [
  '.github/factory/ratchets.json',
  '.github/workflows/factory-heartbeat.yml',
  'scripts/lib/factory-heartbeat-sla.mjs',
  'scripts/factory-ratchet-registry-check.mjs',
];
const COST = [
  'scripts/lib/factory-cost-ratchets.mjs',
  'docs/metrics/factory-cost-metrics.json',
  '.github/factory/ratchet-candidates.json',
];

test('numeric caps stay 20 and cursor stays 6', () => {
  assert.equal(OPEN_PR_CAP, 20);
  const policy = JSON.parse(
    readFileSync(
      new URL('../lanes/pr-wip-policy.json', import.meta.url),
      'utf8'
    )
  );
  assert.equal(policy.caps.cursor, 6);
  assert.equal(policy.defaultCap, 6);
  assert.equal(policy.minCap, 4);
});

test('heartbeat and cost-ratchet paths bypass; product and mixed files do not', () => {
  assert.equal(
    automatedCiPr({ files: HEARTBEAT, title: 'feat: heartbeat' }),
    true
  );
  assert.equal(automatedCiPr({ files: COST, title: 'chore: cost' }), true);
  assert.equal(
    automatedCiPr({ files: ['.github/workflows/ci.yml'], title: 'ci: repair' }),
    true
  );
  assert.equal(
    automatedCiPr({
      files: ['scripts/lib/open-pr-cap.mjs'],
      title: 'ci: bypass automated factory PRs from open-PR caps',
    }),
    true
  );
  assert.equal(
    automatedCiPr({ files: ['apps/web/lib/a.ts'], title: 'feat(web): x' }),
    false
  );
  assert.equal(
    automatedCiPr({
      files: ['.github/workflows/ci.yml', 'apps/web/lib/a.ts'],
      title: 'ci: mixed',
    }),
    false
  );
  assert.equal(
    automatedCiPr({ files: ['docs/guide.md'], title: 'docs: product notes' }),
    false
  );
  assert.equal(automatedCiPr({ title: 'ci: no files' }), false);
  assert.equal(
    automatedCiPr({
      files: ['.github/workflows/ci.yml'],
      changedFiles: 4,
      title: 'ci: truncated',
    }),
    false
  );
});

test('Cap A admits a CI-class subject even when the flat fallback is full', () => {
  const graphql = () => ({
    data: {
      repository: {
        pullRequests: {
          pageInfo: { hasNextPage: false },
          nodes: Array.from({ length: 20 }, (_, i) => ({
            number: 1000 + i,
            isDraft: false,
          })),
        },
      },
    },
  });
  const held = capAdmission(
    { title: 'feat(web): x', files: ['apps/web/a.ts'] },
    graphql
  );
  assert.equal(held.allowed, false);
  const admitted = capAdmission(
    { title: 'ci: heartbeat', files: HEARTBEAT },
    graphql
  );
  assert.equal(admitted.allowed, true);
  assert.equal(admitted.exemption, 'ci-pr-class');
});

test('CI-class non-draft PRs do not occupy a lane slot', () => {
  const health = laneHealth([normalizePr(prNode(1, { lane: 'ci' }), NOW)], {
    now: NOW,
  });
  assert.equal(health.lanes.ci?.slots.length ?? 0, 0);
});

test('classifier CLI batch matches the module', () => {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./ci-pr-class.mjs', import.meta.url)), '--batch'],
    {
      encoding: 'utf8',
      input: JSON.stringify([
        { files: HEARTBEAT, title: 'feat: heartbeat' },
        { files: ['apps/web/lib/a.ts'], title: 'feat(web): x' },
      ]),
    }
  );
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), [true, false]);
});

test('admit CLI denies with open-pr-cap-unknown when the file re-read throws', () => {
  const out = [];
  const code = cli(
    ['admit', '--pr', '9', '--subject-stdin'],
    args => {
      if (args[0] === 'pr' && args[1] === 'view')
        return { status: 1, stdout: '', stderr: 'pr view failed' };
      return { status: 0, stdout: '', stderr: '' };
    },
    m => out.push(m),
    () => JSON.stringify({ title: 'feat(web): x', labels: [] })
  );
  assert.equal(code, CAP_EXIT);
  assert.match(out.join('\n'), /^open-pr-cap-unknown:/);
});

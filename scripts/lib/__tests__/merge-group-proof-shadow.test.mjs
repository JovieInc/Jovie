import { describe, expect, it, vi } from 'vitest';
import { measureProof } from '../merge-group-proof-shadow.mjs';

const base = 'a'.repeat(40);
const head = 'b'.repeat(40);
const previousHead = 'c'.repeat(40);
const tree = 'd'.repeat(40);
const laneDefinitionHash = 'e'.repeat(40);
const repository = 'JovieInc/Jovie';

function fixture() {
  const current = { sha: head, tree: { sha: tree }, parents: [{ sha: base }] };
  const previous = { ...structuredClone(current), sha: previousHead };
  const definition = { sha: laneDefinitionHash };
  const run = {
    id: 1,
    event: 'merge_group',
    status: 'completed',
    conclusion: 'success',
    run_attempt: 1,
    path: '.github/workflows/ci.yml',
    head_repository: { full_name: repository },
    head_branch: `gh-readonly-queue/main/pr-123-${base}`,
    head_sha: previousHead,
    head_commit: { id: previousHead, tree_id: tree },
  };
  const job = {
    name: 'Ovie Typecheck (combined)',
    conclusion: 'success',
    labels: ['ubuntu-latest'],
    steps: [
      {
        name: 'Typecheck independent Ovie app',
        conclusion: 'success',
        started_at: '2026-12-06T00:00:00Z',
        completed_at: '2026-12-06T00:01:30Z',
      },
    ],
  };
  const responses = {
    [`git/commits/${head}`]: current,
    [`contents/.github/workflows/ci.yml?ref=${head}`]: definition,
    'actions/workflows/ci.yml/runs?event=merge_group&status=completed&per_page=50':
      {
        workflow_runs: [run],
      },
    [`git/commits/${previousHead}`]: previous,
    'actions/runs/1/attempts/1/jobs?per_page=100': { jobs: [job] },
  };
  const api = vi.fn(async path => {
    if (!(path in responses)) throw new Error('unexpected lookup');
    return responses[path];
  });
  const input = {
    api,
    repository,
    base,
    head,
    laneDefinitionHash,
  };
  return { input, current, previous, definition, run, job };
}

describe('merge-group proof shadow', () => {
  it('measures only the successful typecheck step on an equivalent prior tree', async () => {
    const { input } = fixture();
    expect(await measureProof(input)).toEqual({
      reason: 'match',
      wouldSkipMinutes: 1.5,
      proofRunId: 1,
      key: { tree, base, laneDefinitionHash, runner: 'ubuntu-latest' },
    });
    expect(input.api).toHaveBeenCalledTimes(5);
  });

  it.each([
    [
      'different tree',
      f => {
        f.run.head_commit.tree_id = base;
      },
      'no-prior-run',
    ],
    [
      'other base',
      f => {
        f.previous.parents = [{ sha: head }];
      },
      'prior-key-mismatch',
    ],
    [
      'workflow change',
      f => {
        f.definition.sha = tree;
      },
      'workflow-changed',
    ],
    [
      'other runner',
      f => {
        f.job.labels = ['self-hosted'];
      },
      'no-green-lane',
    ],
    [
      'failed run',
      f => {
        f.run.conclusion = 'failure';
      },
      'no-prior-run',
    ],
    [
      'PR run',
      f => {
        f.run.event = 'pull_request';
      },
      'no-prior-run',
    ],
    [
      'partial rerun',
      f => {
        f.run.run_attempt = 2;
      },
      'no-prior-run',
    ],
    [
      'current head',
      f => {
        f.run.head_sha = head;
        f.run.head_commit.id = head;
      },
      'no-prior-run',
    ],
    [
      'skipped step',
      f => {
        f.job.steps[0].conclusion = 'skipped';
      },
      'lane-did-not-run',
    ],
    [
      'API error',
      f => {
        f.input.api.mockRejectedValue(new Error('offline'));
      },
      'api-error',
    ],
  ])('records zero for %s', async (_name, mutate, reason) => {
    const f = fixture();
    mutate(f);
    expect(await measureProof(f.input)).toEqual({
      reason,
      wouldSkipMinutes: 0,
    });
  });
});

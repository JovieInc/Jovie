// ci-lane: script-contract-vitest group=automation-liveness-outcome-sweep
import { describe, expect, it, vi } from 'vitest';
import { catchUpCostGate } from '../../cost-anomaly-catchup.mjs';

const now = Date.parse('2026-12-02T18:20:30Z');
const receipt = {
  repo: 'JovieInc/Jovie',
  workflow: 'cost-anomaly-gate.yml',
  branch: 'main',
  conclusions: ['success', 'failure'],
};
const endpoint =
  '/repos/JovieInc/Jovie/actions/workflows/cost-anomaly-gate.yml';

function run(created, updated, status = 'completed', conclusion = 'success') {
  return {
    head_branch: 'main',
    created_at: new Date(now - created * 60_000).toISOString(),
    updated_at: new Date(now - updated * 60_000).toISOString(),
    status,
    conclusion,
  };
}

function api(...workflow_runs) {
  return {
    rest: vi.fn(async method =>
      method === 'GET'
        ? { status: 200, json: () => ({ workflow_runs }) }
        : { status: 204, json: () => undefined }
    ),
  };
}

describe('cost anomaly heartbeat catch-up', () => {
  it('requests one event-volume evaluation after 77 minutes of silence', async () => {
    const github = api(run(78, 77));
    await expect(catchUpCostGate(github, receipt, 60, now)).resolves.toBe(
      'dispatch-requested'
    );
    expect(github.rest).toHaveBeenCalledTimes(2);
    expect(github.rest).toHaveBeenNthCalledWith(
      2,
      'POST',
      `${endpoint}/dispatches`,
      { ref: 'main', inputs: { heartbeat_catchup: true } },
      { maxAttempts: 1 }
    );
  });

  it.each([
    ['Gem already recovered', run(22, 21), 'heartbeat-recovered'],
    [
      'a catch-up is queued',
      run(30, 30, 'queued', null),
      'run-active-or-recent',
    ],
    [
      'a dispatch was just cancelled',
      run(2, 1, 'completed', 'cancelled'),
      'run-active-or-recent',
    ],
  ])('skips dispatch when %s', async (_, recent, result) => {
    const github = api(recent, run(78, 77));
    await expect(catchUpCostGate(github, receipt, 60, now)).resolves.toBe(
      result
    );
    expect(github.rest).toHaveBeenCalledTimes(1);
  });

  it('requires readable evidence before dispatching', async () => {
    const github = api({ ...run(78, 77), updated_at: null });
    await expect(catchUpCostGate(github, receipt, 60, now)).rejects.toThrow(
      'Cost gate run history is unreadable'
    );
    expect(github.rest).toHaveBeenCalledTimes(1);
  });
});

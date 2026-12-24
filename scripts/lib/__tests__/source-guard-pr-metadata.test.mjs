import { expect, it } from 'vitest';
import { selectSourceGuards } from '../../ci-fast-lanes.mjs';
import { WEB_SOURCE_READ_GUARD_INPUTS } from '../web-source-read-tests.mjs';

const selected = (event, files) =>
  selectSourceGuards(event, files).map(guard => guard.id);

it.each([
  'scripts/lib/__tests__/api-quota-sampling.test.mjs',
  'scripts/lib/guard-test-network-guard.mjs',
  'scripts/lib/guard-test-network.ratchet.gen.json',
])(
  'checks the existing guard-test network ratchet during preflight for %s',
  file => {
    const guard = selectSourceGuards('pull_request', [file]).find(
      candidate => candidate.id === 'test-hygiene'
    );
    expect(guard).toBeDefined();
    expect(guard.command).toContain(
      'node scripts/lib/__tests__/guard-test-network-guard.test.mjs'
    );
    expect(guard.prOnly).toBe(false);
  }
);

it.each(['pull_request', 'merge_group', 'push'])(
  'runs ci-schedule-inventory and automation-registry on %s when a workflow changes',
  event => {
    const workflow = '.github/workflows/upstash-quota-headroom.yml';
    const workflowGuards = [
      'ci-schedule-inventory',
      'automation-registry',
      'anti-slop',
      'external-api-guard',
    ];
    const prOnlyGuards =
      event === 'pull_request'
        ? [
            ...(WEB_SOURCE_READ_GUARD_INPUTS.test(workflow)
              ? ['web-source-read-tests']
              : []),
            'script-contracts',
            'merged-with-base-invariants',
            'gate-weakening-detector',
            'runner-routing-python',
          ]
        : [];
    const [first, ...rest] = workflowGuards;
    const deadEventJobs = event === 'pull_request' ? ['dead-event-jobs'] : [];
    expect(selected(event, [workflow])).toEqual([
      first,
      ...deadEventJobs,
      ...rest,
      ...prOnlyGuards,
    ]);
  }
);

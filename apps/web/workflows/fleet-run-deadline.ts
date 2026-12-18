import { sleep } from 'workflow';
import type {
  FleetRunDeadline,
  FleetRunExpiry,
} from '@/lib/fleet-ledger/store.server';

/**
 * Fleet run deadline (JOV-17527). Armed once per attempt when a run starts:
 * a durable sleep until `deadlineAt`, not a sweep. If the attempt is still
 * non-terminal when it wakes, the run is marked `timed_out`, an alert is
 * raised and exactly one repair run is opened. The repair run's own deadline
 * is watched in the same workflow; a repair that also times out alerts and
 * stops (no repair of a repair).
 */
export async function checkFleetRunDeadline(
  deadline: FleetRunDeadline
): Promise<FleetRunExpiry> {
  'use step';

  const { expireFleetRun } = await import('@/lib/fleet-ledger/store.server');
  const expiry = await expireFleetRun(deadline.runId, deadline.attempt);
  if (expiry.expired) {
    const { captureError } = await import('@/lib/error-tracking');
    await captureError(
      'Fleet run passed its deadline without a terminal state',
      new Error(`fleet run ${deadline.runId} timed out`),
      {
        route: 'workflow:fleet-run-deadline',
        fleetRunId: deadline.runId,
        fleetAgent: expiry.agent,
        attempt: deadline.attempt,
        deadlineAt: deadline.deadlineAt,
        repairRunId: expiry.repair?.runId ?? null,
      }
    );
  }
  return expiry;
}

export async function fleetRunDeadlineWorkflow(
  deadline: FleetRunDeadline
): Promise<{ readonly checked: number; readonly lastExpiry: FleetRunExpiry }> {
  'use workflow';

  let next: FleetRunDeadline | null = deadline;
  let checked = 0;
  let lastExpiry: FleetRunExpiry = { expired: false, reason: 'not_checked' };
  while (next && checked < 2) {
    await sleep(new Date(next.deadlineAt));
    lastExpiry = await checkFleetRunDeadline(next);
    checked += 1;
    next = lastExpiry.expired ? lastExpiry.repair : null;
  }
  return { checked, lastExpiry };
}

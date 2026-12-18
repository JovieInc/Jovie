import type { FleetLedgerCaller } from './caller.server';
import type { FleetRunEventInput } from './contract';
import type { FleetRunDeadline, FleetRunWriteResult } from './store.server';

export interface FleetLedgerWriteDependencies {
  record(input: FleetRunEventInput): Promise<FleetRunWriteResult>;
  /** Starts the durable deadline workflow for one attempt. */
  armDeadline(deadline: FleetRunDeadline): Promise<void>;
  reportFailure(message: string, error: unknown): Promise<void>;
}

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
}

function callerLabel(caller: FleetLedgerCaller): string {
  return caller.kind === 'github' ? `github:${caller.subject}` : caller.kind;
}

/**
 * One authenticated, validated start, step or finish. Success is returned
 * only after the row commits and, for a start, after its deadline is armed.
 * A failed arm answers 503 so the client retries the same start; the replay
 * re-arms it.
 */
export async function writeFleetLedgerEvent(
  event: FleetRunEventInput,
  caller: FleetLedgerCaller,
  deps: FleetLedgerWriteDependencies
): Promise<Response> {
  const input: FleetRunEventInput =
    event.kind === 'start'
      ? {
          ...event,
          metadata: { ...event.metadata, caller: callerLabel(caller) },
        }
      : event;
  let result: FleetRunWriteResult;
  try {
    result = await deps.record(input);
  } catch (error) {
    await deps.reportFailure('Fleet ledger write failed', error);
    return json(
      { ok: false, code: 'ledger_unavailable', retryable: true },
      503
    );
  }
  if (!result.ok) return json(result, result.status);
  if (result.deadline) {
    try {
      await deps.armDeadline(result.deadline);
    } catch (error) {
      await deps.reportFailure('Fleet run deadline arm failed', error);
      return json(
        { ok: false, code: 'deadline_unarmed', retryable: true },
        503
      );
    }
  }
  return json({
    ok: true,
    outcome: result.outcome,
    runId: result.runId,
    state: result.state,
    attempts: result.attempts,
  });
}

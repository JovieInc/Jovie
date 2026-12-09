/**
 * Lane-level helpers for CI typecheck telemetry and runner-kill classification.
 */
import {
  annotateRunnerKillFailures,
  isRunnerKillExitCode,
  logIndicatesRunnerKill,
} from './ci-typecheck-telemetry.mjs';
import { parseWebTestTypecheckMetrics } from './web-test-typecheck-diagnostics.mjs';

/** @param {string} laneId @param {{ output?: string }} outcome @param {string} status */
export function typecheckTelemetryForLane(laneId, outcome, status) {
  if (laneId !== 'web-tests-typecheck') return undefined;
  if (status !== 'success' && status !== 'failure') return undefined;
  const diagnostics = parseWebTestTypecheckMetrics(outcome.output ?? '');
  return Object.keys(diagnostics).length > 0 ? { diagnostics } : undefined;
}

/** @param {number | null | undefined} code @param {string | undefined} signal */
export function shellAsyncExitCode(code, signal) {
  if (code != null) return code;
  if (signal === 'SIGKILL') return 137;
  if (signal === 'SIGTERM') return 143;
  return 1;
}

/**
 * @param {{ status: string, laneId: string, outcome: { code?: number, output?: string } }} input
 * @param {(laneId: string, output: string) => boolean} isInfrastructure
 */
export function classifyLaneKillState(input, isInfrastructure) {
  const runnerKillFailure =
    input.status === 'failure' &&
    (isRunnerKillExitCode(input.outcome.code) ||
      logIndicatesRunnerKill(input.outcome.output));
  const infrastructureFailure =
    input.status === 'failure' &&
    !runnerKillFailure &&
    isInfrastructure(input.laneId, input.outcome.output ?? '');
  return { runnerKillFailure, infrastructureFailure };
}

/** @param {{ id: string }} lane @param {number | undefined} exitCode */
export function reportRunnerKillLaneFailure(lane, exitCode) {
  annotateRunnerKillFailures([{ laneId: lane.id, exitCode }]);
}

/** @param {boolean} runnerKillFailure @param {boolean} infrastructureFailure @param {string} status */
export function formatLaneStatusLog(
  runnerKillFailure,
  infrastructureFailure,
  status
) {
  if (runnerKillFailure) return 'runner kill';
  if (infrastructureFailure) return 'infrastructure failure';
  return status;
}

/**
 * @param {{
 *   lane: { id: string, name: string, nextLocalCommand: string },
 *   status: string,
 *   outcome: { code?: number, commandReceipt?: unknown },
 *   logExcerpt: string,
 *   durationMs: number,
 *   skipped: boolean,
 *   runnerKillFailure: boolean,
 *   infrastructureFailure: boolean,
 * }} params
 */
/** @param {{ lane: { id: string, name: string, nextLocalCommand: string }, logExcerpt: string, durationMs: number }} params */
export function buildSkippedLaneResult(params) {
  return {
    id: params.lane.id,
    name: params.lane.name,
    nextLocalCommand: params.lane.nextLocalCommand,
    status: 'skipped',
    logExcerpt: params.logExcerpt,
    durationMs: params.durationMs,
    ...(params.lane.id === 'structural'
      ? {
          structuralCommands: {
            state: 'not-run',
            catalogId: null,
            rows: [],
          },
        }
      : {}),
  };
}

export function buildLaneResult(params) {
  const typecheckTelemetry = typecheckTelemetryForLane(
    params.lane.id,
    params.outcome,
    params.status
  );
  return {
    id: params.lane.id,
    name: params.lane.name,
    nextLocalCommand: params.lane.nextLocalCommand,
    status: params.status,
    logExcerpt: params.logExcerpt,
    durationMs: params.durationMs,
    exitCode: params.skipped ? null : params.outcome.code,
    ...(typecheckTelemetry ? { typecheckTelemetry } : {}),
    ...(params.runnerKillFailure ? { failureKind: 'runner-kill' } : {}),
    ...(params.infrastructureFailure ? { failureKind: 'infrastructure' } : {}),
    ...(params.lane.id === 'structural'
      ? {
          structuralCommands: params.outcome.commandReceipt ?? {
            state: params.skipped ? 'not-run' : 'missing',
            catalogId: null,
            rows: [],
          },
        }
      : {}),
  };
}

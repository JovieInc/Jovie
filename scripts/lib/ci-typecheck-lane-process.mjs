/**
 * Process-level reporting shared by the ci-fast lanes.
 *
 * A lane tree killed from outside (the merge queue's hosted runners lost nine
 * of eighteen `ci-fast (typecheck)` jobs to SIGTERM on 2026-12-08) exits with a
 * signal and no code, so the lane log ends at its header and the group's
 * 70-101 jobs go with it. These helpers keep the kill and the typecheck
 * concurrency decision in the log instead.
 */

import { spawn } from 'node:child_process';
import { typecheckOverlapReason } from './ci-typecheck-overlap.mjs';

/** bash-compatible exit status for a signalled child (128 + signal number). */
export const SIGNAL_EXIT_CODES = Object.freeze({
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143,
  SIGKILL: 137,
});

/**
 * @param {string} command
 * @param {NodeJS.Signals | null | undefined} signal
 * @returns {string} an empty string unless the child was signalled
 */
export function laneTerminationLine(command, signal) {
  if (!signal) return '';
  const shown = String(command).split('\n')[0].slice(0, 120);
  return `\n[ci-fast] ${shown}: terminated by ${signal}\n`;
}

/**
 * Lane result for a child that exited or was killed.
 * @param {{ code: number | null, signal: NodeJS.Signals | null, stdout: Buffer[], stderr: Buffer[], command: string }} input
 * @returns {{ code: number, output: string }}
 */
export function laneResult({ code, signal, stdout, stderr, command }) {
  return {
    code: code ?? SIGNAL_EXIT_CODES[signal ?? ''] ?? 1,
    output: `${Buffer.concat(stdout)}${Buffer.concat(stderr)}${laneTerminationLine(command, signal)}`,
  };
}

/**
 * Print the typecheck group's concurrency decision before its first lane
 * starts, so a lane that leaves no output still names the setting that ran.
 * @param {readonly {id: string}[]} selectedLanes
 * @param {readonly string[]} typecheckIds
 * @param {(line: string) => void} [log]
 * @returns {string} the line, or an empty string for another group
 */
export function laneNote(selectedLanes, typecheckIds, log = console.log) {
  const selectedIds = selectedLanes.map(lane => lane.id);
  if (!selectedIds.some(id => typecheckIds.includes(id))) return '';
  const line = `[ci-fast] typecheck lanes: ${typecheckOverlapReason()}`;
  log(line);
  return line;
}

/** Async twin of shell() so structural commands can overlap. */
export function runLaneProcess(command, env, cwd) {
  return new Promise(resolveResult => {
    const stdout = [];
    const stderr = [];
    const child = spawn(command, {
      shell: true,
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.on('error', error =>
      resolveResult({ code: 1, output: String(error) })
    );
    child.on('close', (code, signal) =>
      resolveResult(laneResult({ code, signal, stdout, stderr, command }))
    );
  });
}

/**
 * One kill switch for every agent this repository starts.
 * Set JOVIE_AGENTS_STOPPED=1 to stop. Unset leaves agents running.
 * This module does not flip the live value.
 */

export const AGENTS_KILL_SWITCH = 'JOVIE_AGENTS_STOPPED';

/** @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env] */
export function agentsStopped(env = process.env) {
  return env[AGENTS_KILL_SWITCH] === '1';
}

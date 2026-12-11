/**
 * @typedef {'pull_request' | 'merge_group' | 'push' | 'local' | 'other'} CiMode
 * @typedef {Readonly<{
 *   mode: CiMode,
 *   eventName: string,
 *   ref: string | undefined,
 *   baseRef: string | undefined,
 *   sha: string | undefined,
 *   scmBase: string | undefined,
 *   runId: string | undefined,
 *   runAttempt: string | undefined,
 * }>} CiContext
 */

/** @param {NodeJS.ProcessEnv} env @returns {CiContext} */
export function readCiContext(env) {
  const eventName = env.GITHUB_EVENT_NAME || '';
  const mode =
    eventName === 'pull_request' ||
    eventName === 'merge_group' ||
    eventName === 'push'
      ? eventName
      : eventName
        ? 'other'
        : 'local';
  return Object.freeze({
    mode,
    eventName,
    ref: env.GITHUB_REF || undefined,
    baseRef: env.GITHUB_BASE_REF || undefined,
    sha: env.GITHUB_SHA || undefined,
    scmBase: env.TURBO_SCM_BASE || undefined,
    runId: env.GITHUB_RUN_ID || undefined,
    runAttempt: env.GITHUB_RUN_ATTEMPT || undefined,
  });
}

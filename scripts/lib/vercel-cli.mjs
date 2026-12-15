/**
 * The Vercel CLI pin for scheduled provider reads.
 *
 * `npx -y vercel@latest` is a silent dependency on upstream argument surface.
 * CLI 68 moved `vercel usage` under `vercel billing usage`, and spend-guard
 * started failing every hour on a command the CLI had removed hours earlier
 * (TIM-284). Pin the version so an upgrade is a reviewed change, and let the
 * read fall back to the old command shape so one CLI generation cannot blind
 * the guard on its own.
 */
export const VERCEL_CLI_VERSION = '68.9.0';

/** The argv prefix for the Vercel CLI; `VERCEL_BIN` exists for tests and local runs. */
export function vercelBin(env = process.env) {
  return (env.VERCEL_BIN || `npx -y vercel@${VERCEL_CLI_VERSION}`).split(' ');
}

/**
 * `vercel usage …` argument sets, newest shape first.
 *
 * CLI 68 renamed the command without changing its flags or JSON, so the same
 * `--breakdown`/`--group-by`/`--json` arguments are tried against the new
 * command and then the old one.
 */
export function usageCommandShapes(rest) {
  return [
    ['billing', 'usage', ...rest],
    ['usage', ...rest],
  ];
}

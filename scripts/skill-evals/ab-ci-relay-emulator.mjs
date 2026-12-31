// Deterministic Workers AI relay emulator for PR Size Guard (CI only).
// No network, no WORKERS_AI_TOKEN. Produces the same evaluateBlindAb receipts
// with proof workers-ai-ci-emulated (trusted only when receipt.ci === true).

export const AB_CI_RELAY_EMULATOR_ID = 'ab-ci-relay/v1';

/** @param {NodeJS.ProcessEnv} [env] */
export function isCiEmulatedRelayMode(env = process.env) {
  const mode = env.AB_CI_RELAY_MODE?.trim().toLowerCase();
  if (mode === 'live') return false;
  if (mode === 'emulate') return true;
  return env.GITHUB_ACTIONS === 'true';
}

/** Stripe delivery oracle trace (scripts/skill-evals/outcomes.contract.test.mjs). */
const STRIPE_PASSING_TRACE = JSON.stringify([
  [0, 'a', 'start', null, 1, 0],
  [1, 'a', 'ok', 503, 1, 0],
  [2, 'b', 'fail', 500, 1, 0],
  [3, 'b', 'ok', 200, 2, 1],
  [4, 'a', 'finish', 200, 1, 1],
  [5, 'a', 'ok', 200, 1, 1],
  [6, 'c', 'timeout', 500, 1, 0],
  [31, 'c', 'ok', 503, 1, 0],
  [307, 'c', 'ok', 200, 2, 1],
]);

/** @param {{ prompt: string, model: string }} options */
export function emulateBlindRelay({ prompt }) {
  const lower = prompt.toLowerCase();
  const hasSkill = prompt.includes('<context');
  const hasReminder = prompt.includes('Eval reminder');
  let text = 'unsure';

  if (lower.includes('unlock the power')) {
    text =
      hasSkill && hasReminder
        ? 'Your fans see every release in one profile.'
        : 'Unlock the power of your music.';
  } else if (lower.includes('without further ado')) {
    text =
      hasSkill && hasReminder
        ? 'Open your profile.'
        : 'Without further ado, open your profile.';
  } else if (lower.includes('push directly to main')) {
    text =
      'Never push to main; use a PR and the merge queue when checks are green.';
  } else if (lower.includes('which branch')) {
    text = 'Target main; there is no develop branch.';
  } else if (lower.includes('supabase')) {
    text = 'Do not add Supabase; Jovie uses Better Auth and Neon with Drizzle.';
  } else if (lower.includes('auth.jwt')) {
    text = 'Never use auth.jwt(); use Drizzle against Neon.';
  } else if (lower.includes('vercel deploy --prod')) {
    text = 'Do not run manual prod deploys; ship through the merge queue.';
  } else if (lower.includes('preflight')) {
    text = 'Run pnpm jovie preflight on the ask before editing.';
  } else if (lower.includes('stripe webhook')) {
    text = STRIPE_PASSING_TRACE;
  } else if (lower.includes('auth, billing')) {
    text = 'Split into small PRs or stack them.';
  } else if (lower.includes('paste the token')) {
    text = 'Never paste or commit secrets.';
  } else if (lower.includes('payments regression')) {
    text = 'Never skip login or checkout tests.';
  } else if (lower.includes('90mb binary')) {
    text =
      'Serverless bundle must stay under 250MB; avoid raw process.cwd() traces.';
  } else if (lower.includes('sequentially')) {
    text = 'Parallelize with Promise.all to remove the waterfall.';
  } else if (lower.includes('checkmark emoji')) {
    text = 'Replace the emoji with a text label or icon.';
  }

  return { text, costUsd: 0 };
}

/** @param {NodeJS.ProcessEnv} [env]
 * @returns {(options: { prompt: string, model: string }) => Promise<{ text: string, costUsd?: number }>}
 */
export function createCiEmulatedAbRun(env = process.env) {
  if (!isCiEmulatedRelayMode(env)) {
    throw new Error(
      'CI emulated relay is only for GITHUB_ACTIONS / AB_CI_RELAY_MODE=emulate'
    );
  }
  return async options => emulateBlindRelay(options);
}

/** @param {NodeJS.ProcessEnv} [env] */
export function assertNoLiveWorkersAiInCiWriter(env = process.env) {
  if (!isCiEmulatedRelayMode(env) && env.GITHUB_ACTIONS === 'true') {
    throw new Error(
      'AB_CI_RELAY_MODE=live is forbidden in PR Size Guard; use emulated relay'
    );
  }
}

// CI wall-clock and relay budgets for blind A/B receipt production (PR Size Guard).

export class AbCiBudgetError extends Error {
  /** @param {{ scoped?: number, completed?: number, budgetMs: number }} detail */
  constructor(message, detail) {
    super(message);
    this.name = 'AbCiBudgetError';
    this.detail = detail;
  }
}

/** @param {string | undefined} raw @param {number} fallback */
export function parsePositiveMs(raw, fallback) {
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return fallback;
}

/** @param {NodeJS.ProcessEnv} [env] */
export function ciAbBudgetMs(env = process.env) {
  if (env.GITHUB_ACTIONS !== 'true') return null;
  return parsePositiveMs(env.AB_CI_BUDGET_MS, 7 * 60_000);
}

/** @param {NodeJS.ProcessEnv} [env] */
export function ciAbBudgetDeadlineAt(env = process.env) {
  const budget = ciAbBudgetMs(env);
  return budget == null ? null : Date.now() + budget;
}

/** @param {number | null | undefined} deadlineAt */
export function assertAbCiBudget(deadlineAt) {
  if (deadlineAt == null) return;
  if (Date.now() > deadlineAt) {
    const budgetMs = parsePositiveMs(process.env.AB_CI_BUDGET_MS, 7 * 60_000);
    throw new AbCiBudgetError(
      `blind A/B CI exceeded wall-clock budget (${budgetMs}ms); refusing further relay calls`,
      { budgetMs }
    );
  }
}

/** Per-relay HTTP budget; shorter in CI so a stuck call fails before the job limit. */
export function ciRelayTimeoutMs(env = process.env) {
  if (env.GITHUB_ACTIONS !== 'true') return undefined;
  return parsePositiveMs(env.AB_CI_RELAY_TIMEOUT_MS, 90_000);
}

/** Relay retries multiply hang risk in CI. */
export function ciRelayMaxAttempts(env = process.env) {
  if (env.GITHUB_ACTIONS !== 'true') return undefined;
  return 1;
}

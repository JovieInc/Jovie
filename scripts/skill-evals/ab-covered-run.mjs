// Included Workers AI capacity only: bind relay call for blind A/B evals.

import { callRelay } from '../output-quality/judge-core.mjs';
import { ciRelayMaxAttempts, ciRelayTimeoutMs } from './ab-ci-budget.mjs';
import { runRelay } from './live.mjs';

/**
 * @returns {(options: { prompt: string, model: string }) => Promise<{ text: string, costUsd?: number }>}
 */
export function createCoveredAbRun(env = process.env) {
  if (!env.WORKERS_AI_TOKEN?.trim()) {
    throw new Error('Workers AI is metered; covered inference required');
  }
  const timeoutMs = ciRelayTimeoutMs(env);
  const maxAttempts = ciRelayMaxAttempts(env);
  const relay = opts =>
    callRelay({
      ...opts,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(maxAttempts !== undefined ? { maxAttempts } : {}),
    });
  return ({ prompt, model }) => runRelay({ prompt, model, call: relay });
}

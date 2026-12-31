// Included Workers AI capacity only: bind relay call for blind A/B evals.

import { callRelay } from '../output-quality/judge-core.mjs';
import { runRelay } from './live.mjs';

/**
 * @returns {(options: { prompt: string, model: string }) => Promise<{ text: string, costUsd?: number }>}
 */
export function createCoveredAbRun() {
  if (!process.env.WORKERS_AI_TOKEN?.trim()) {
    throw new Error('Workers AI is metered; covered inference required');
  }
  return ({ prompt, model }) => runRelay({ prompt, model, call: callRelay });
}

/**
 * Intent Router
 * Routes classified intents to the appropriate CRUD handler.
 */

import type { DetectedIntent } from '../types';
import { HANDLER_REGISTRY } from './registry';
import type { CRUDResult, HandlerContext } from './types';

/**
 * Route a detected intent to its handler and return the result.
 * Returns null if no handler is registered for the intent category.
 */
export async function routeIntent(
  intent: DetectedIntent,
  context: HandlerContext
): Promise<CRUDResult | null> {
  const handler = HANDLER_REGISTRY[intent.category];
  if (!handler) {
    return null;
  }

  return handler.handle(intent, context);
}

/**
 * Route for a surface that replies in text only (web chat's shortcut path).
 * Returns null when the step needs a confirmation card, so the turn goes on to
 * the model, whose tools render it. Text alone would promise what nothing does.
 */
export async function routeTextIntent(
  intent: DetectedIntent,
  context: HandlerContext
): Promise<CRUDResult | null> {
  const result = await routeIntent(intent, context);
  return result?.clientAction?.startsWith('propose_') ? null : result;
}

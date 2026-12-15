import routingRegistry from './routing.json';

/**
 * Typed view of `routing.json`, the single source of truth for which provider
 * serves which model call. Runtime routing in `sdk.ts` and the drift check in
 * `scripts/ai-routing-check.mjs` both read the same file.
 */
export type AiRoute = 'token-pass-only' | 'gateway-only' | 'workers-ai-only';

export interface AiRoutingCaller {
  readonly id: string;
  readonly route: AiRoute;
  readonly models: readonly string[];
}

export const AI_ROUTING = routingRegistry;

export function isChatCall(input: {
  readonly functionId?: string;
  readonly tags?: readonly unknown[];
}): boolean {
  return (
    /chat/iu.test(input.functionId ?? '') ||
    (input.tags ?? []).some(tag => /chat/iu.test(String(tag)))
  );
}

// Apply the same restriction at the high-level SDK and direct model boundaries.
export function requiresTokenPass(modelId: string): boolean {
  return AI_ROUTING.callers.some(
    caller =>
      caller.id.startsWith('jovie-web.') &&
      caller.route === 'token-pass-only' &&
      caller.models.includes(modelId)
  );
}

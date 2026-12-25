/**
 * Cloudflare Workers AI client for the helpfulness eval, through the shared
 * API client layer (.claude/rules/external-apis.md).
 *
 * Workers AI bills the account's payment method, not the AI Gateway balance, so
 * eval turns and judges never draw the Gateway balance (cost guard 2026-10-28).
 * Startup credits stopped covering Workers AI on 2026-12-01.
 * It hosts the production chat model (zai glm-5.3), so the subject is the
 * same model artists talk to.
 *
 * Auth (either path; relay preferred on Cursor agent VMs / CI):
 *   - Relay: WORKERS_AI_TOKEN (+ optional WORKERS_AI_BASE_URL). Hits the
 *     jovie-workers-ai OpenAI-compatible relay; no CLOUDFLARE_ACCOUNT_ID.
 *   - Direct: CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (or wrangler OAuth).
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiClient } from '../../../../../packages/api-client/client.ts';
import { hashCredential } from '../../../../../packages/api-client/store.ts';
import { workersAiAliasBlocked } from '../../../lib/ai/routing.ts';

export const WORKERS_AI_SUBJECT_MODEL = '@cf/zai-org/glm-5.3';
/**
 * Cheap judge. Not glm-5.3-flash: that model carries Summer's production
 * traffic on this account and its per-minute limit is shared.
 */
export const WORKERS_AI_CHEAP_JUDGE = '@cf/openai/gpt-oss-120b';
/**
 * One-shot fallback when the live jovie-workers-ai relay rejects gpt-oss
 * (`model not allowed`) before ASS-17 deploy rolls the allowlist. Must stay
 * off glm-5.3 / glm-5.3-flash (Summer share + answerer ≠ judge).
 */
export const WORKERS_AI_CHEAP_JUDGE_FALLBACK =
  '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
/** Resolve the paid judge aliases shared by the eval runners. */
export function resolveWorkersAiJudge(spec: string): string {
  if (spec === 'cheap') return WORKERS_AI_CHEAP_JUDGE;
  if (spec === 'strong') {
    throw new Error(
      'The strong Workers AI judge retired (JOV-13150). Calibrate a successor with eval:helpfulness --calibrate --judge <@cf model>.'
    );
  }
  return spec;
}

/**
 * Live relay HTTP 400 body: `{"error":{"message":"model not allowed",...}}`.
 * Also matches allowlist phrasing from older/relay variants.
 */
export function isWorkersAiModelAllowlistError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  if (!/\bHTTP 400\b/.test(text)) return false;
  return /model not allowed|not (?:on |in )?the allowlist|allowlist/i.test(
    text
  );
}

/**
 * When primary is the cheap judge and the error is an allowlist miss, return
 * the one-shot fallback model; otherwise null (caller rethrows).
 */
export function cheapJudgeFallbackModel(
  primary: string,
  error: unknown
): string | null {
  if (primary !== WORKERS_AI_CHEAP_JUDGE) return null;
  if (!isWorkersAiModelAllowlistError(error)) return null;
  return WORKERS_AI_CHEAP_JUDGE_FALLBACK;
}

/**
 * Run `fn(primary)`; on a cheap-judge allowlist miss, retry once with
 * {@link WORKERS_AI_CHEAP_JUDGE_FALLBACK}. Other models/errors pass through.
 */
export async function withCheapJudgeFallback<T>(
  primary: string,
  fn: (model: string) => Promise<T>,
  onFallback?: (fallback: string, error: unknown) => void
): Promise<T> {
  try {
    return await fn(primary);
  } catch (error) {
    const fallback = cheapJudgeFallbackModel(primary, error);
    if (!fallback) throw error;
    onFallback?.(fallback, error);
    return await fn(fallback);
  }
}

const ROUTING = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '../../../lib/ai/routing.json'
    ),
    'utf8'
  )
) as { providers: { 'workers-ai': { relayBaseUrl: string } } };

/** Same relay as production (`apps/web/lib/ai/workers-ai.ts`). */
export const WORKERS_AI_RELAY_BASE_URL: string =
  ROUTING.providers['workers-ai'].relayBaseUrl;

export interface WaiMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string | null;
  readonly tool_calls?: readonly WaiToolCall[];
  readonly tool_call_id?: string;
}

export interface WaiToolCall {
  readonly id: string;
  readonly type: 'function';
  readonly function: { readonly name: string; readonly arguments: string };
}

export interface WaiTool {
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Record<string, unknown>;
  };
}

export interface WaiResult {
  readonly message: WaiMessage;
  readonly usage: { readonly input: number; readonly output: number };
}

export type WorkersAiConfig =
  | {
      readonly mode: 'relay';
      /** OpenAI-compatible base ending in `/v1` (no trailing slash). */
      readonly baseUrl: string;
      /** Current bearer. Called per request so short-lived tokens refresh. */
      readonly token: () => string;
    }
  | {
      readonly mode: 'direct';
      readonly accountId: string;
      readonly token: () => string;
    };

/**
 * Minimum gap between calls to one model. Workers AI rate limits per model
 * per account, and Summer's production route shares this account
 * (glm-5.3-flash), so the eval paces itself well under the limit.
 */
export const WORKERS_AI_MIN_INTERVAL_MS = 5_000;

export function chatCompletionsUrl(config: WorkersAiConfig): string {
  if (config.mode === 'relay') {
    return `${config.baseUrl.replace(/\/+$/u, '')}/chat/completions`;
  }
  return `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/v1/chat/completions`;
}

export function workersAiChat(config: WorkersAiConfig) {
  const nextSlot = new Map<string, number>();
  const pace = async (model: string) => {
    const now = Date.now();
    const slot = Math.max(now, nextSlot.get(model) ?? 0);
    nextSlot.set(model, slot + WORKERS_AI_MIN_INTERVAL_MS);
    if (slot > now) await new Promise(r => setTimeout(r, slot - now));
  };
  // One ledger bucket per model: Workers AI rate limits per model, so a 429
  // on one model must not open the breaker for the others.
  const clients = new Map<string, ReturnType<typeof createApiClient>>();
  const credentialRoot =
    config.mode === 'relay'
      ? hashCredential('cloudflare', `relay:${config.baseUrl}`)
      : hashCredential('cloudflare', config.accountId);
  const clientFor = (model: string) => {
    let client = clients.get(model);
    if (!client) {
      client = createApiClient({
        provider: 'cloudflare',
        credential: `${credentialRoot}:${model}`,
        authorize: headers => {
          headers.set('authorization', `Bearer ${config.token()}`);
        },
      });
      clients.set(model, client);
    }
    return client;
  };
  const url = chatCompletionsUrl(config);

  return async function chat(input: {
    readonly model: string;
    readonly messages: readonly WaiMessage[];
    readonly tools?: readonly WaiTool[];
    readonly maxTokens?: number;
    /** Matches production's streamText `reasoning` (lib/constants/ai-models). */
    readonly reasoningEffort?: 'low' | 'medium' | 'high';
  }): Promise<WaiResult> {
    await pace(input.model);
    // Direct evaluation bypasses the relay.
    if (workersAiAliasBlocked(input.model)) {
      throw new Error('DeepSeek 1017 unavailable: unapproved alias to 1214');
    }
    const response = await clientFor(input.model).request({
      url,
      method: 'POST',
      priority: 'default',
      headers: { 'content-type': 'application/json' },
      body: {
        model: input.model,
        messages: input.messages,
        ...(input.tools && input.tools.length > 0
          ? { tools: input.tools, tool_choice: 'auto' }
          : {}),
        max_tokens: input.maxTokens ?? 4096,
        ...(input.reasoningEffort
          ? { reasoning_effort: input.reasoningEffort }
          : {}),
      },
      maxAttempts: 3,
      // Reasoning models take tens of seconds per turn.
      timeoutMs: 180_000,
    });
    if (response.status >= 400) {
      throw new Error(
        `Workers AI ${input.model} HTTP ${response.status}: ${response.text.slice(0, 300)}`
      );
    }
    const json = response.json<{
      choices?: { message?: WaiMessage }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    }>();
    const message = json.choices?.[0]?.message;
    if (!message) throw new Error(`Workers AI ${input.model}: no message`);
    return {
      message,
      usage: {
        input: json.usage?.prompt_tokens ?? 0,
        output: json.usage?.completion_tokens ?? 0,
      },
    };
  };
}

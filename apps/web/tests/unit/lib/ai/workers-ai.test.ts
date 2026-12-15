import { beforeEach, describe, expect, it, vi } from 'vitest';

const envState = vi.hoisted(() => ({
  WORKERS_AI_TOKEN: 'cf-test-token' as string | undefined,
  WORKERS_AI_BASE_URL: undefined as string | undefined,
}));

vi.mock('@/lib/env-server', () => ({
  env: new Proxy(
    {},
    { get: (_target, key) => envState[key as keyof typeof envState] }
  ),
}));

import {
  isWorkersAiConfigured,
  WORKERS_AI_MODEL_MAP,
  workersAiLanguageModel,
  workersAiModelFor,
} from '@/lib/ai/workers-ai';
import { GATEWAY_ALLOWED_MODELS } from '@/lib/constants/ai-models';

describe('lib/ai/workers-ai', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    envState.WORKERS_AI_TOKEN = 'cf-test-token';
  });

  it('only maps Gateway-allowlisted, non-banned models to Workers AI twins', () => {
    for (const gatewayId of Object.keys(WORKERS_AI_MODEL_MAP)) {
      expect(GATEWAY_ALLOWED_MODELS).toContain(gatewayId);
      expect(gatewayId).not.toMatch(/^(openai|anthropic)\//u);
    }
    expect(workersAiModelFor('typesafe-ai/jev')).toBeUndefined();
  });

  it('is off without a token', () => {
    envState.WORKERS_AI_TOKEN = undefined;
    expect(isWorkersAiConfigured()).toBe(false);
    expect(workersAiLanguageModel('zai/glm-5.3-flash')).toBeUndefined();
  });

  it('ignores a leftover bearer for both supported model tiers', () => {
    expect(isWorkersAiConfigured()).toBe(false);
    for (const id of Object.keys(WORKERS_AI_MODEL_MAP)) {
      expect(workersAiLanguageModel(id)).toBeUndefined();
    }
  });
});

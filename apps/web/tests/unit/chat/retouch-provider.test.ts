import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isRetouchConfigured,
  RetouchGatewayUnconfiguredError,
  runRetouchModel,
} from '@/lib/services/retouching/provider-gemini';

const { gateway, generateText } = vi.hoisted(() => ({
  gateway: vi.fn(),
  generateText: vi.fn(),
}));

vi.mock('@/lib/ai/sdk', () => ({ gateway, generateText }));
vi.mock('@/lib/env-server', () => ({
  env: {
    get AI_GATEWAY_API_KEY() {
      return process.env.AI_GATEWAY_API_KEY;
    },
  },
}));

describe('Retouch Gateway policy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    { apiKey: 'test-key', vercel: undefined },
    { apiKey: undefined, vercel: '1' },
  ])('rejects editing with configured Gateway auth ($vercel)', async input => {
    vi.stubEnv('AI_GATEWAY_API_KEY', input.apiKey);
    vi.stubEnv('VERCEL', input.vercel);

    expect(isRetouchConfigured()).toBe(false);
    await expect(
      runRetouchModel({
        sourceImageUrl: 'https://example.com/portrait.jpg',
        prompt: 'Retouch this portrait',
      })
    ).rejects.toBeInstanceOf(RetouchGatewayUnconfiguredError);
    expect(gateway).not.toHaveBeenCalled();
    expect(generateText).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGatewayModel, envState } = vi.hoisted(() => ({
  mockGatewayModel: vi.fn((modelId: string) => ({
    provider: 'gateway',
    modelId,
    doGenerate: vi.fn(),
    doStream: vi.fn(),
  })),
  envState: { WORKERS_AI_TOKEN: undefined as string | undefined },
}));

vi.mock('@ai-sdk/gateway', () => ({
  createGateway: vi.fn(() => mockGatewayModel),
  gateway: vi.fn(),
}));

vi.mock('@/lib/env-server', () => ({
  env: new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'WORKERS_AI_TOKEN' ? envState.WORKERS_AI_TOKEN : undefined,
    }
  ),
}));

import { gateway, routeCallProvider } from '@/lib/ai/sdk';
import { STREAM_FIRST_CHUNK_TIMEOUT_MS } from '@/lib/ai/stream-stall-guard';

const gatewayModel = (id: string) => mockGatewayModel(id);
describe('Workers AI routing in the shared AI layer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    envState.WORKERS_AI_TOKEN = 'cf-test-token';
  });

  it.each(['jovie-chat', 'jovie-insight-generator'])(
    'restricts %s to Token Pass even with a stale Workers token and caller overrides',
    functionId => {
      const model = gatewayModel('zai/glm-5.3-flash');
      const args = [
        {
          model,
          experimental_telemetry: { functionId },
          providerOptions: {
            gateway: {
              only: ['other'],
              order: ['other'],
              models: ['alternate'],
              byok: { other: [{ apiKey: 'fixture' }] },
              tags: ['test'],
            },
          },
        },
      ] as const;
      const [routed] = routeCallProvider(args, {});
      expect(routed.model).toBe(model);
      expect(routed.providerOptions.gateway).toMatchObject({
        only: ['token-pass'],
        models: [],
        byok: {},
        tags: ['test'],
      });
      expect(routed.providerOptions.gateway.order).not.toContain('other');
    }
  );

  it('also restricts strings without a Workers token', () => {
    envState.WORKERS_AI_TOKEN = undefined;
    const [request] = routeCallProvider(
      [{ model: 'zai/glm-5.3' }] as const,
      {}
    );
    expect(request).toMatchObject({
      providerOptions: { gateway: { only: ['token-pass'] } },
    });
  });

  it('leaves models with no Workers AI twin alone (Jev stays on the Gateway)', () => {
    const args = [
      {
        model: gatewayModel('typesafe-ai/jev'),
        experimental_telemetry: { functionId: 'jovie-critic' },
      },
    ] as const;

    expect(routeCallProvider(args, {})).toBe(args);
  });

  it('leaves custom wrapper models (chat rotation) alone', () => {
    const rotating = {
      provider: 'jovie-gateway-rotate',
      modelId: 'zai/glm-5.3',
      doGenerate: vi.fn(),
      doStream: vi.fn(),
    };
    const args = [
      {
        model: rotating,
        experimental_telemetry: { functionId: 'jovie-insight-generator' },
      },
    ] as const;

    expect(routeCallProvider(args, {})).toBe(args);
  });

  it.each(['doStream', 'doGenerate'] as const)(
    '%s stops on exhausted credit without a second provider',
    async method => {
      const rejected = Object.assign(new Error('No remaining credits'), {
        statusCode: 403,
      });
      const run = vi.fn().mockRejectedValue(rejected);
      mockGatewayModel.mockReturnValueOnce({
        provider: 'gateway',
        modelId: 'zai/glm-5.3',
        doGenerate: run,
        doStream: run,
      });
      const network = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('unexpected network'));
      try {
        const model = gateway('zai/glm-5.3') as unknown as Record<
          typeof method,
          (options: unknown) => Promise<unknown>
        >;
        await expect(model[method]({})).rejects.toBe(rejected);
        expect(run).toHaveBeenCalledTimes(1);
        expect(run).toHaveBeenCalledWith(
          expect.objectContaining({
            providerOptions: expect.objectContaining({
              gateway: expect.objectContaining({ only: ['token-pass'] }),
            }),
          })
        );
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
      }
    }
  );

  it('bounds a Gateway stream that never answers, even with no Workers AI twin', async () => {
    envState.WORKERS_AI_TOKEN = undefined;
    vi.useFakeTimers();
    try {
      mockGatewayModel.mockReturnValueOnce({
        provider: 'gateway',
        modelId: 'zai/glm-5.3-flash',
        doGenerate: vi.fn(),
        doStream: vi.fn(() => new Promise(() => undefined)),
      });
      const model = gateway('zai/glm-5.3-flash') as unknown as {
        doStream: (options: unknown) => Promise<unknown>;
      };
      const pending = model.doStream({});
      const settled = expect(pending).rejects.toMatchObject({
        name: 'StreamStallError',
        phase: 'first-chunk',
      });
      await vi.advanceTimersByTimeAsync(STREAM_FIRST_CHUNK_TIMEOUT_MS + 1);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });
});

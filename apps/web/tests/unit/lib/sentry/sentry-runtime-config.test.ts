import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  vercelAIIntegration: vi.fn(() => ({ name: 'VercelAI' })),
}));
vi.mock('@sentry/nextjs', () => sdk);
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});
describe('Sentry runtime instrumentation', () => {
  it.each(['vercel-preview', 'vercel-production', undefined])(
    'uses the build environment %s for browser, Node and Edge events',
    async environment => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', environment);
      const { getBaseClientConfig } = await import('@/lib/sentry/config');
      await import('../../../../sentry.server.config');
      await import('../../../../sentry.edge.config');

      const expectedEnvironment = environment ?? 'development';
      expect(getBaseClientConfig().environment).toBe(expectedEnvironment);
      expect(sdk.init).toHaveBeenCalledTimes(2);
      const runtimeOptions = expect.objectContaining({
        environment: expectedEnvironment,
      });
      expect(sdk.init).toHaveBeenNthCalledWith(1, runtimeOptions);
      expect(sdk.init).toHaveBeenNthCalledWith(2, runtimeOptions);
    }
  );

  it('does not install the unsupported Vercel AI integration on Edge', async () => {
    await import('../../../../sentry.edge.config');
    expect(sdk.init).toHaveBeenCalledOnce();
    expect(sdk.vercelAIIntegration).not.toHaveBeenCalled();
    expect(sdk.init.mock.calls[0]?.[0].dataCollection.genAI).toEqual({
      inputs: false,
      outputs: false,
    });
  });
  it('retains Node AI instrumentation with explicit input/output privacy', async () => {
    await import('../../../../sentry.server.config');
    expect(sdk.vercelAIIntegration).toHaveBeenCalledWith({
      recordInputs: false,
      recordOutputs: false,
    });
    expect(sdk.init.mock.calls[0]?.[0].integrations).toEqual([
      { name: 'VercelAI' },
    ]);
    expect(sdk.init.mock.calls[0]?.[0].dataCollection.genAI).toEqual({
      inputs: false,
      outputs: false,
    });
  });
});

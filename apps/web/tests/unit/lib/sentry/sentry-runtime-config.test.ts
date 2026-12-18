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
  it.each([
    ['preview', 'vercel-preview'],
    ['production', 'vercel-production'],
    ['', 'development'],
  ] as const)(
    'tags browser, Node, and Edge events for %j as %s',
    async (declared, expected) => {
      vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', declared);
      vi.stubEnv('VERCEL', '');
      vi.stubEnv('VERCEL_ENV', '');
      const { getBaseClientConfig, getBaseServerConfig } = await import(
        '@/lib/sentry/config'
      );
      await import('../../../../sentry.server.config');
      await import('../../../../sentry.edge.config');

      expect(getBaseClientConfig().environment).toBe(expected);
      expect(getBaseServerConfig().environment).toBe(expected);
      expect(sdk.init).toHaveBeenCalledTimes(2);
      const runtimeOptions = expect.objectContaining({ environment: expected });
      expect(sdk.init).toHaveBeenNthCalledWith(1, runtimeOptions);
      expect(sdk.init).toHaveBeenNthCalledWith(2, runtimeOptions);
    }
  );

  it('falls back to a hosted VERCEL_ENV when the public tag is unset', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_ENVIRONMENT', '');
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const { getBaseServerConfig } = await import('@/lib/sentry/config');
    await import('../../../../sentry.server.config');
    expect(getBaseServerConfig().environment).toBe('vercel-preview');
    expect(sdk.init).toHaveBeenCalledWith(
      expect.objectContaining({ environment: 'vercel-preview' })
    );
  });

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

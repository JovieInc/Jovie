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
afterEach(() => vi.resetModules());
describe('Sentry runtime instrumentation', () => {
  it('does not install the unsupported Vercel AI integration on Edge', async () => {
    await import('../../../../sentry.edge.config');
    expect(sdk.init).toHaveBeenCalledOnce();
    expect(sdk.vercelAIIntegration).not.toHaveBeenCalled();
    expect(sdk.init.mock.calls[0]?.[0].dataCollection.genAI).toEqual({
      inputs: false,
      outputs: false,
    });
  });
  it('does not suppress thrown task entitlement errors', async () => {
    await import('../../../../sentry.server.config');
    const ignored = sdk.init.mock.calls[0]?.[0].ignoreErrors as Array<
      string | RegExp
    >;
    for (const message of [
      'TasksUpgradeRequiredError: Tasks requires a Pro plan.',
      'Tasks requires a Pro plan.',
      'Release plans require a Pro plan.',
    ]) {
      expect(
        ignored.some(rule =>
          typeof rule === 'string' ? message.includes(rule) : rule.test(message)
        )
      ).toBe(false);
    }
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

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { generateTextMock, generateObjectMock } = vi.hoisted(() => ({
  generateTextMock: vi.fn(async (_options: unknown) => ({ text: 'ok' })),
  generateObjectMock: vi.fn(async (_options: unknown) => ({ object: {} })),
}));

vi.mock('ai', async () => {
  const actual = await vi.importActual<typeof import('ai')>('ai');
  return {
    ...actual,
    generateText: generateTextMock,
    generateObject: generateObjectMock,
  };
});

vi.mock('@ai-sdk/gateway', () => ({
  createGateway: vi.fn(() => vi.fn()),
  gateway: vi.fn(),
}));

import {
  GATEWAY_APP_TAG,
  GATEWAY_UNTAGGED_FEATURE_TAG,
  generateObject,
  generateText,
  withGatewayReportingTags,
} from '@/lib/ai/sdk';

describe('withGatewayReportingTags', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renames legacy Token Pass options without changing gateway routing', () => {
    const legacy = { reasoningEffort: 'low' };
    const providerOptions = Object.freeze({
      'token-pass': legacy,
      gateway: { models: ['model-a'], tags: ['feature:chat'] },
    });
    const call = withGatewayReportingTags({
      model: 'model-a',
      providerOptions,
    });
    expect(call.model).toBe('model-a');
    expect(call.providerOptions).not.toHaveProperty('token-pass');
    expect(call.providerOptions.tokenPass).toEqual(legacy);
    expect(call.providerOptions.gateway).toMatchObject({
      models: ['model-a'],
      tags: expect.arrayContaining(['feature:chat']),
    });
  });

  it('keeps canonical settings authoritative when options overlap', () => {
    const { providerOptions } = withGatewayReportingTags({
      providerOptions: {
        'token-pass': { user: 'artist', reasoningEffort: 'high' },
        tokenPass: { reasoningEffort: 'low' },
      },
    });
    expect(providerOptions).not.toHaveProperty('token-pass');
    expect(providerOptions.tokenPass).toEqual({
      user: 'artist',
      reasoningEffort: 'low',
    });
  });

  it('derives the feature tag from the telemetry function id', () => {
    expect(
      withGatewayReportingTags({
        prompt: 'x',
        experimental_telemetry: { functionId: 'jovie-email-classifier' },
      }).providerOptions
    ).toEqual({
      gateway: {
        tags: [
          'feature:jovie-email-classifier',
          GATEWAY_APP_TAG,
          'usage:web:system:jovie-email-classifier',
        ],
      },
    });
  });

  it('keeps caller tags and other provider options', () => {
    expect(
      withGatewayReportingTags({
        experimental_telemetry: {
          functionId: 'actual',
          metadata: { accountClass: 'dogfood' },
        },
        providerOptions: {
          anthropic: { thinking: { type: 'disabled' } },
          gateway: { order: ['anthropic'], tags: ['feature:jovie-chat'] },
        },
      }).providerOptions
    ).toEqual({
      anthropic: { thinking: { type: 'disabled' } },
      gateway: {
        order: ['anthropic'],
        tags: [
          'feature:jovie-chat',
          GATEWAY_APP_TAG,
          'usage:web:dogfood:actual',
        ],
      },
    });
  });

  it('marks untagged call sites so they show up in the report', () => {
    expect(withGatewayReportingTags({ prompt: 'x' }).providerOptions).toEqual({
      gateway: {
        tags: [
          GATEWAY_UNTAGGED_FEATURE_TAG,
          GATEWAY_APP_TAG,
          'usage:web:system:',
        ],
      },
    });
  });

  it('tags calls made through the wrapped SDK functions', async () => {
    await generateText({
      model: 'm' as never,
      prompt: 'x',
      experimental_telemetry: { functionId: 'hud-humanize-pr-title' },
    });
    await generateObject({
      model: 'm' as never,
      prompt: 'x',
      output: 'no-schema',
      experimental_telemetry: { functionId: 'jovie-insight-generator' },
    } as never);

    expect(generateTextMock.mock.calls[0]?.[0]).toMatchObject({
      providerOptions: {
        gateway: {
          tags: [
            'feature:hud-humanize-pr-title',
            GATEWAY_APP_TAG,
            'usage:web:system:hud-humanize-pr-title',
          ],
        },
      },
    });
    expect(generateObjectMock.mock.calls[0]?.[0]).toMatchObject({
      providerOptions: {
        gateway: {
          tags: [
            'feature:jovie-insight-generator',
            GATEWAY_APP_TAG,
            'usage:web:system:jovie-insight-generator',
          ],
        },
      },
    });
  });
});

describe('background reasoning default', () => {
  beforeEach(() => vi.clearAllMocks());

  it('defaults non-chat generate calls to low reasoning', async () => {
    await generateText({
      prompt: 'x',
      experimental_telemetry: { functionId: 'jovie-email-classifier' },
    } as never);
    expect(generateTextMock.mock.calls[0]?.[0]).toMatchObject({
      reasoning: 'low',
    });
  });

  it('keeps a caller-set reasoning level', async () => {
    await generateObject({ prompt: 'x', reasoning: 'high' } as never);
    expect(generateObjectMock.mock.calls[0]?.[0]).toMatchObject({
      reasoning: 'high',
    });
  });

  it('leaves chat-tagged calls on the provider default', async () => {
    await generateText({
      prompt: 'x',
      experimental_telemetry: { functionId: 'jovie-chat-title' },
    } as never);
    expect(generateTextMock.mock.calls[0]?.[0]).not.toHaveProperty('reasoning');
  });
});

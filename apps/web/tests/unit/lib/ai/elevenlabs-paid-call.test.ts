import { MemoryLedgerStore } from '@jovie/api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  serverFetch: vi.fn(),
  getWebLedgerStore: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: hoisted.env }));
vi.mock('@/lib/http/server-fetch', () => ({
  serverFetch: hoisted.serverFetch,
}));
vi.mock('@/lib/api-client/ledger-bridge', () => ({
  getWebLedgerStore: hoisted.getWebLedgerStore,
}));

const VOICE = { voiceId: 'voice/1', body: '{"text":"hello"}' };

function audio(bytes = 'mpeg') {
  return new Response(bytes, {
    status: 200,
    headers: { 'content-type': 'audio/mpeg' },
  });
}

describe('ElevenLabs paid calls', () => {
  beforeEach(() => {
    vi.resetModules();
    hoisted.serverFetch.mockReset();
    hoisted.getWebLedgerStore.mockReset();
    hoisted.getWebLedgerStore.mockReturnValue(new MemoryLedgerStore());
    hoisted.env.ELEVENLABS_API_KEY = 'test-key';
    hoisted.env.ELEVENLABS_DAILY_HARD_CAP_USD = undefined;
  });

  it('returns audio as base64 and authenticates the request', async () => {
    hoisted.serverFetch.mockResolvedValue(audio('mpeg-bytes'));
    const { elevenLabsTextToSpeech } = await import(
      '@/lib/ai/elevenlabs-paid-call'
    );

    await expect(elevenLabsTextToSpeech(VOICE)).resolves.toEqual({
      audioBase64: Buffer.from('mpeg-bytes').toString('base64'),
      mimeType: 'audio/mpeg',
    });
    const [url, init] = hoisted.serverFetch.mock.calls[0];
    expect(String(url)).toBe(
      'https://api.elevenlabs.io/v1/text-to-speech/voice%2F1'
    );
    expect(new Headers(init.headers).get('xi-api-key')).toBe('test-key');
  });

  it('stops before the provider once the shared daily cap is spent', async () => {
    hoisted.env.ELEVENLABS_DAILY_HARD_CAP_USD = '0.05';
    hoisted.serverFetch.mockImplementation(async () => audio());
    const first = await import('@/lib/ai/elevenlabs-paid-call');
    await first.elevenLabsTextToSpeech(VOICE);

    // A second server instance shares the ledger, not the module state.
    vi.resetModules();
    const second = await import('@/lib/ai/elevenlabs-paid-call');
    const error = await second
      .elevenLabsTextToSpeech(VOICE)
      .catch((caught: unknown) => caught);

    expect(second.isElevenLabsBudgetExceededError(error)).toBe(true);
    expect(hoisted.serverFetch).toHaveBeenCalledTimes(1);
  });

  it('reserves clone budget without calling the provider', async () => {
    hoisted.env.ELEVENLABS_DAILY_HARD_CAP_USD = '0.05';
    const { reserveElevenLabsToolBudget, isElevenLabsBudgetExceededError } =
      await import('@/lib/ai/elevenlabs-paid-call');

    await expect(reserveElevenLabsToolBudget()).resolves.toBeUndefined();
    const error = await reserveElevenLabsToolBudget().catch(
      (caught: unknown) => caught
    );

    expect(isElevenLabsBudgetExceededError(error)).toBe(true);
    expect(hoisted.serverFetch).not.toHaveBeenCalled();
  });

  it('keeps the provider status when a voice is missing', async () => {
    hoisted.serverFetch.mockImplementation(
      async () => new Response('voice not found', { status: 404 })
    );
    const { elevenLabsTextToSpeech, isElevenLabsBudgetExceededError } =
      await import('@/lib/ai/elevenlabs-paid-call');

    const error = await elevenLabsTextToSpeech(VOICE).catch(
      (caught: unknown) => caught
    );
    expect(error).toMatchObject({ status: 404 });
    expect(isElevenLabsBudgetExceededError(error)).toBe(false);
  });

  it('rejects a success response that is not audio', async () => {
    hoisted.serverFetch.mockImplementation(async () =>
      Response.json({ detail: 'queued' })
    );
    const { elevenLabsTextToSpeech } = await import(
      '@/lib/ai/elevenlabs-paid-call'
    );

    await expect(elevenLabsTextToSpeech(VOICE)).rejects.toThrow(
      'Unexpected ElevenLabs TTS response shape'
    );
  });
});

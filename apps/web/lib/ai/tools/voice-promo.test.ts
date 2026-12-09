import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVoicePromoTool, type VoicePromoResult } from './voice-promo';

const elevenLabsMock = vi.hoisted(() => ({
  elevenLabsTextToSpeech: vi.fn(),
}));

vi.mock('@/lib/ai/elevenlabs-paid-call', () => ({
  elevenLabsTextToSpeech: elevenLabsMock.elevenLabsTextToSpeech,
  isElevenLabsBudgetExceededError: (error: unknown) =>
    error instanceof Error && error.name === 'ElevenLabsBudgetExceededError',
  ElevenLabsBudgetExceededError: class ElevenLabsBudgetExceededError extends Error {
    readonly name = 'ElevenLabsBudgetExceededError';
    constructor(message: string) {
      super(message);
    }
  },
}));

type Execute = (input: Record<string, unknown>) => Promise<VoicePromoResult>;

const voicePromo = createVoicePromoTool({
  profileId: 'profile-1',
  artistName: 'Night Bus',
}).execute as unknown as Execute;

const VOICE_ID = 'cloned-voice-1234';
const AUDIO = Buffer.from('ID3-fake-mpeg-bytes');

describe('voicePromo chat tool', () => {
  beforeEach(() => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'test-elevenlabs-key');
    elevenLabsMock.elevenLabsTextToSpeech.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("a radio drop made in chat comes back as playable audio in the artist's voice", async () => {
    elevenLabsMock.elevenLabsTextToSpeech.mockResolvedValue({
      audioBase64: AUDIO.toString('base64'),
      mimeType: 'audio/mpeg',
    });

    const result = await voicePromo({
      voiceId: VOICE_ID,
      text: 'This is Night Bus, and you are tuned in',
      targetStation: 'KCRW',
      modelId: 'eleven_turbo_v2_5',
    });

    expect(result.error).toBeUndefined();
    expect(result).toMatchObject({
      success: true,
      mimeType: 'audio/mpeg',
      voiceIdUsed: VOICE_ID,
      textUsed: 'This is Night Bus, and you are tuned in for KCRW',
    });
    expect(Buffer.from(result.audioBase64 ?? '', 'base64')).toEqual(AUDIO);
    expect(elevenLabsMock.elevenLabsTextToSpeech).toHaveBeenCalledWith(
      expect.objectContaining({
        voiceId: VOICE_ID,
        body: expect.stringContaining('This is Night Bus'),
      })
    );
  });

  it('says the voice is missing instead of returning silence', async () => {
    elevenLabsMock.elevenLabsTextToSpeech.mockRejectedValue(
      Object.assign(new Error('not found'), { status: 404 })
    );

    const result = await voicePromo({
      voiceId: VOICE_ID,
      text: 'Hello radio land',
      modelId: 'eleven_turbo_v2_5',
    });

    expect(result.success).toBe(false);
    expect(result.audioBase64).toBeUndefined();
    expect(result.error).toContain(`Voice ${VOICE_ID} not found`);
  });

  it('makes no call when ElevenLabs is not set up', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', '');

    const result = await voicePromo({
      voiceId: VOICE_ID,
      text: 'Hello radio land',
      modelId: 'eleven_turbo_v2_5',
    });

    expect(result.success).toBe(false);
    expect(elevenLabsMock.elevenLabsTextToSpeech).not.toHaveBeenCalled();
  });
});

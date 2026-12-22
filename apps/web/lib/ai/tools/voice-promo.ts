import { tool } from 'ai';
import { z } from 'zod';
import {
  ElevenLabsBudgetExceededError,
  elevenLabsTextToSpeech,
  isElevenLabsBudgetExceededError,
} from '@/lib/ai/elevenlabs-paid-call';
import {
  aiChatVoicePromoBurstLimiter,
  aiChatVoicePromoLimiter,
  limitChatToolUse,
} from '@/lib/rate-limit';

/**
 * Voice Promo Tool (promotion.voice-promo per ai-skills-system.md design)
 *
 * Generates short promotional audio drops / radio station liners from a user's
 * cloned voice (ElevenLabs voice ID) + text/prompt.
 */

export interface VoicePromoContext {
  readonly profileId: string;
  readonly artistName?: string | null;
  /** Account id the ElevenLabs budget is keyed on (JOV-17313). */
  readonly clerkUserId: string;
  // Future: pass clonedVoiceId from profile if stored; for now tool accepts voiceId param.
}

export const voicePromoInputSchema = z.object({
  voiceId: z
    .string()
    .min(10)
    .describe(
      'ElevenLabs voice ID from a prior cloned voice (user must have completed cloning consent flow).'
    ),
  text: z
    .string()
    .min(3)
    .max(280)
    .describe(
      'The exact script / liner text to speak (e.g. "Hey this is [Artist] with a new drop for [Station] — check out my latest on Jovie"). Keep short for radio drop.'
    ),
  style: z
    .string()
    .max(120)
    .optional()
    .describe(
      'Optional style or delivery direction (e.g. "energetic radio DJ drop, slight reverb, upbeat").'
    ),
  targetStation: z
    .string()
    .max(80)
    .optional()
    .describe(
      'Optional target radio station / DJ name for personalization in prompt.'
    ),
  modelId: z
    .enum(['eleven_turbo_v2_5', 'eleven_multilingual_v2'])
    .optional()
    .default('eleven_turbo_v2_5')
    .describe(
      'ElevenLabs model. Turbo v2.5 for speed/low latency promo; multilingual for non-English.'
    ),
});

export type VoicePromoInput = z.infer<typeof voicePromoInputSchema>;

export interface VoicePromoResult {
  success: boolean;
  audioBase64?: string;
  mimeType?: string;
  durationSecondsEstimate?: number;
  voiceIdUsed: string;
  textUsed: string;
  modelUsed: string;
  error?: string;
  retryable?: boolean;
  errorCode?: 'RATE_LIMITED';
  costTier: 'premium';
  note?: string;
}

export function createVoicePromoTool(context: VoicePromoContext) {
  void context;
  return tool({
    description:
      "Generate short promotional audio (radio station drop / liner) using the artist's cloned voice via ElevenLabs. " +
      'Use when the artist says "clone my voice", "make a voice promo", "radio drop", "DJ liner", or "promo audio from my voice". ' +
      'Requires a valid cloned voiceId (from prior 11Labs clone consent). Returns playable base64 audio + metadata. Premium feature.',
    inputSchema: voicePromoInputSchema,
    execute: async (args: VoicePromoInput): Promise<VoicePromoResult> => {
      const apiKey = process.env.ELEVENLABS_API_KEY;
      if (!apiKey) {
        return {
          success: false,
          voiceIdUsed: args.voiceId,
          textUsed: args.text,
          modelUsed: args.modelId,
          costTier: 'premium',
          error:
            'ELEVENLABS_API_KEY not configured (ops: add to Doppler jovie-web/dev and restart).',
        };
      }

      // Per-account ElevenLabs budget (JOV-17313): burst, then daily, like album art.
      const limited = await limitChatToolUse(
        [aiChatVoicePromoBurstLimiter, aiChatVoicePromoLimiter],
        context.clerkUserId,
        'Voice promo limit reached. Please try again later.'
      );
      if (limited) {
        return {
          ...limited,
          voiceIdUsed: args.voiceId,
          textUsed: args.text,
          modelUsed: args.modelId,
          costTier: 'premium',
        };
      }

      // Build the text with optional style/station personalization (explicit, product-obsessed)
      let finalText = args.text.trim();
      if (args.targetStation || args.style) {
        const extras = [
          args.targetStation ? `for ${args.targetStation}` : '',
          args.style ? `(${args.style})` : '',
        ]
          .filter(Boolean)
          .join(' ');
        if (extras) {
          finalText = `${finalText} ${extras}`.trim();
        }
      }

      const body = JSON.stringify({
        text: finalText,
        model_id: args.modelId,
        voice_settings: {
          stability: 0.75,
          similarity_boost: 0.85,
          style: 0.6,
          use_speaker_boost: true,
        },
      });

      try {
        const { audioBase64, mimeType } = await elevenLabsTextToSpeech({
          voiceId: args.voiceId,
          body,
        });

        const bytesPerSecApprox = 16_000;
        const byteLength = Buffer.byteLength(audioBase64, 'base64');
        const durationSecondsEstimate = Math.max(
          3,
          Math.round(byteLength / bytesPerSecApprox)
        );

        return {
          success: true,
          audioBase64,
          mimeType,
          durationSecondsEstimate,
          voiceIdUsed: args.voiceId,
          textUsed: finalText,
          modelUsed: args.modelId,
          costTier: 'premium',
          note: 'Playable promo audio generated. For production: persist to release_assets + CDN + async job (see gh-9808 plan for webhook/cron extension). Cost tracked via ElevenLabs usage.',
        };
      } catch (err: unknown) {
        if (isElevenLabsBudgetExceededError(err)) {
          const budget = err as ElevenLabsBudgetExceededError;
          return {
            success: false,
            voiceIdUsed: args.voiceId,
            textUsed: finalText,
            modelUsed: args.modelId,
            costTier: 'premium',
            error: `ElevenLabs daily spend cap reached. ${budget.message}`,
          };
        }
        const status =
          err && typeof err === 'object' && 'status' in err
            ? (err as { status?: number }).status
            : undefined;
        const message = err instanceof Error ? err.message : String(err);
        if (status === 401 || status === 403) {
          return {
            success: false,
            voiceIdUsed: args.voiceId,
            textUsed: finalText,
            modelUsed: args.modelId,
            costTier: 'premium',
            error: `ElevenLabs auth error (${status}). Confirm API key has TTS + voice access and clone consent was granted for this voice.`,
          };
        }
        if (status === 404) {
          return {
            success: false,
            voiceIdUsed: args.voiceId,
            textUsed: finalText,
            modelUsed: args.modelId,
            costTier: 'premium',
            error: `Voice ${args.voiceId} not found or not accessible. Re-clone or check ElevenLabs dashboard for the voice ID.`,
          };
        }
        if (err instanceof Error && err.name === 'ServerFetchTimeoutError') {
          return {
            success: false,
            voiceIdUsed: args.voiceId,
            textUsed: finalText,
            modelUsed: args.modelId,
            costTier: 'premium',
            error:
              'ElevenLabs request timed out (>30s). Try shorter text or retry.',
          };
        }
        return {
          success: false,
          voiceIdUsed: args.voiceId,
          textUsed: finalText,
          modelUsed: args.modelId,
          costTier: 'premium',
          error: `Voice promo generation error: ${message}`,
        };
      }
    },
  });
}

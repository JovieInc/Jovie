/**
 * Pitch Generator
 *
 * Generates AI-powered playlist pitches for music releases using
 * structured output via the Vercel AI SDK.
 *
 * Follows the same pattern as insight-generator.ts:
 * generateObject + Zod schema + AI Gateway.
 */

import { z } from 'zod';
import { gateway, generateObject } from '@/lib/ai/sdk';
import { type AiTelemetryIdentity, buildAiTelemetry } from '@/lib/ai/telemetry';
import type { EnforcedArtistRule } from '@/lib/artist-rules/gate';
import { PITCH_MODEL } from '@/lib/constants/ai-models';
import {
  assertArtistRulesFloor,
  assertCustomerVoiceFloor,
  withoutDashes,
} from '@/lib/copy/outbound-floor';
import { gateReleasePitch } from './pitch-rules';
import {
  buildPitchDraftSystemPrompt,
  buildPitchDraftUserPrompt,
  buildPitchTrimPrompt,
  buildSystemPrompt,
  buildUserPrompt,
  checklistInputFromPitch,
} from './prompts';
import type { PitchDestination } from './targets';
import {
  type PitchDraftGenerationResult,
  type PitchGenerationResult,
  type PitchInput,
  PLATFORM_LIMITS,
} from './types';

const pitchResponseSchema = z.object({
  spotify: z.string().max(PLATFORM_LIMITS.spotify),
  appleMusic: z.string().max(PLATFORM_LIMITS.appleMusic),
  amazon: z.string().max(PLATFORM_LIMITS.amazon),
  generic: z.string().max(PLATFORM_LIMITS.generic),
});

const pitchDraftResponseSchema = z.object({
  subjectLine: z.string().max(120).nullable(),
  body: z.string().max(2000),
});

/**
 * Truncate text to a maximum length, preferring sentence boundaries.
 * Falls back to a hard slice if no sentence boundary is found.
 */
export function truncateToLimit(text: string, limit: number): string {
  if (text.length <= limit) return text;

  // Try to find the last sentence boundary within the limit
  const truncated = text.slice(0, limit);
  const lastPeriod = truncated.lastIndexOf('. ');
  const lastExclaim = truncated.lastIndexOf('! ');
  const lastQuestion = truncated.lastIndexOf('? ');
  const lastBoundary = Math.max(lastPeriod, lastExclaim, lastQuestion);

  if (lastBoundary > limit * 0.3) {
    // Found a sentence boundary past the first third — use it
    return truncated.slice(0, lastBoundary + 1);
  }

  // No good sentence boundary — hard slice
  return truncated;
}

/**
 * Generates playlist pitches for a release across multiple platforms.
 */
export async function generatePitches(
  input: PitchInput,
  instructions?: string,
  identity?: AiTelemetryIdentity
): Promise<PitchGenerationResult> {
  const { object: written, usage } = await generateObject({
    model: gateway(PITCH_MODEL),
    schema: pitchResponseSchema,
    system: buildSystemPrompt(),
    prompt: buildUserPrompt(input, instructions),
    temperature: 0.4,
    maxOutputTokens: 2048,
    experimental_telemetry: buildAiTelemetry({
      functionId: 'jovie-pitch-generator',
      identity,
      metadata: { model: PITCH_MODEL },
      recordInputs: true,
      recordOutputs: true,
    }),
  });

  const object = {
    spotify: withoutDashes(written.spotify),
    appleMusic: withoutDashes(written.appleMusic),
    amazon: withoutDashes(written.amazon),
    generic: withoutDashes(written.generic),
  };

  // Safety net: hard-cap each pitch to its platform limit, then gate the
  // customer-voice copy floor before any pitch can ship (canon/VOICE.md).
  for (const [platform, text] of Object.entries(object)) {
    assertCustomerVoiceFloor(text, `pitch:${platform}`);
  }
  const pitches = {
    spotify: truncateToLimit(object.spotify, PLATFORM_LIMITS.spotify),
    appleMusic: truncateToLimit(object.appleMusic, PLATFORM_LIMITS.appleMusic),
    amazon: truncateToLimit(object.amazon, PLATFORM_LIMITS.amazon),
    generic: truncateToLimit(object.generic, PLATFORM_LIMITS.generic),
    generatedAt: new Date().toISOString(),
    modelUsed: PITCH_MODEL,
  };

  return {
    pitches,
    promptTokens: usage.inputTokens ?? 0,
    completionTokens: usage.outputTokens ?? 0,
  };
}

/**
 * Generates one destination-aware pitch draft for chat.
 */
export async function generatePitchDraft(params: {
  readonly input: PitchInput;
  readonly destination: PitchDestination;
  readonly instructions?: string;
  readonly identity?: AiTelemetryIdentity;
  /** The artist's active rules; a pitch that breaks a hard one is refused. */
  readonly artistRules?: readonly EnforcedArtistRule[];
}): Promise<PitchDraftGenerationResult> {
  const { input, destination, instructions, identity, artistRules } = params;
  const usage = { inputTokens: 0, outputTokens: 0 };
  const write = async (prompt: string) => {
    const result = await generateObject({
      model: gateway(PITCH_MODEL),
      schema: pitchDraftResponseSchema,
      system: buildPitchDraftSystemPrompt(),
      prompt,
      temperature: 0.4,
      maxOutputTokens: 1200,
      experimental_telemetry: buildAiTelemetry({
        functionId: 'jovie-pitch-draft-generator',
        identity,
        metadata: {
          model: PITCH_MODEL,
          target: destination.target,
          platform: destination.platform ?? 'none',
        },
        recordInputs: true,
        recordOutputs: true,
      }),
    });
    usage.inputTokens += result.usage.inputTokens ?? 0;
    usage.outputTokens += result.usage.outputTokens ?? 0;
    return gateReleasePitch({
      checklist: checklistInputFromPitch(input, instructions),
      proposedDraft: {
        subject: withoutDashes(result.object.subjectLine ?? '').trim(),
        body: withoutDashes(result.object.body).trim(),
      },
    });
  };

  const prompt = buildPitchDraftUserPrompt({
    input,
    destination,
    instructions,
  });
  const limit = destination.characterLimit;
  let gated = await write(prompt);
  if (gated.body && gated.body.length > limit) {
    // One more try at the length; a long pitch still beats no pitch.
    const shorter = await write(
      buildPitchTrimPrompt(prompt, gated.body, limit)
    ).catch(() => null);
    if (shorter?.body && shorter.body.length < gated.body.length)
      gated = shorter;
  }
  const { subject: subjectLine, body } = gated;
  if (!body) throw new Error('The pitch came back empty');

  // Copy floor (canon/VOICE.md): the draft persists on the release and ships
  // in the customer's voice; refuse to produce floor-breaking copy.
  if (subjectLine) {
    assertCustomerVoiceFloor(subjectLine, 'pitch-draft:subject', {
      headline: true,
    });
  }
  assertCustomerVoiceFloor(body, 'pitch-draft:body');
  assertArtistRulesFloor(
    `${subjectLine ?? ''}\n${body}`,
    artistRules,
    'pitch-draft'
  );

  return {
    pitch: {
      target: destination.target,
      platform: destination.platform,
      destinationLabel: destination.label,
      audience: destination.audience,
      subjectLine,
      body,
      generatedAt: new Date().toISOString(),
      modelUsed: PITCH_MODEL,
    },
    destination,
    missing: gated.missing.map(item => item.id),
    promptTokens: usage.inputTokens,
    completionTokens: usage.outputTokens,
  };
}

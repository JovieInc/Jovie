import type { UIMessage } from 'ai';
import { z } from 'zod';
import {
  CONTINUE_WITHOUT_SPOTIFY_COPY,
  ONBOARDING_WIDGET_EVENTS,
  widgetEventDisplayText,
} from '@/lib/chat/onboarding-script/widget-events';
import { formatArtistSelectionMessage } from '@/lib/onboarding/tool-artifact-format';
import { spotifyArtistIdSchema } from '@/lib/validation/schemas/spotify';
import { validateUsernameCore } from '@/lib/validation/username-core';

const stepSchema = z.union([
  z.strictObject({ spotifyArtistId: spotifyArtistIdSchema }),
  z.strictObject({
    onboardingEvent: z.literal(ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE),
    scratchName: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[^\r\n]+$/)
      .optional(),
  }),
  z.strictObject({
    onboardingEvent: z.literal(ONBOARDING_WIDGET_EVENTS.HANDLE_CONFIRMED),
    handle: z.string().refine(value => validateUsernameCore(value).isValid),
  }),
]);

export type OnboardingStep = z.infer<typeof stepSchema>;

/** Metadata alone cannot exempt typed chat. Match the entire single-part
 * button payload and allow only the deterministic script to answer it. */
export function onboardingStep(message?: UIMessage): OnboardingStep | null {
  if (
    message?.role !== 'user' ||
    message.parts.length !== 1 ||
    typeof message.id !== 'string' ||
    !message.id
  )
    return null;
  const part = message.parts[0];
  if (part?.type !== 'text' || typeof part.text !== 'string') return null;
  const parsed = stepSchema.safeParse(message.metadata);
  if (!parsed.success) return null;
  const step = parsed.data;
  if ('spotifyArtistId' in step) {
    const prefix = formatArtistSelectionMessage('');
    const name = part.text.slice(prefix.length);
    return name.trim() &&
      name.length <= 200 &&
      !/[\r\n]/.test(name) &&
      part.text === formatArtistSelectionMessage(name)
      ? step
      : null;
  }
  if (
    'scratchName' in step &&
    /https?:|www\.|open\.spotify\.com/i.test(step.scratchName ?? '')
  )
    return null;
  return part.text ===
    widgetEventDisplayText(step, CONTINUE_WITHOUT_SPOTIFY_COPY) ||
    part.text === widgetEventDisplayText(step)
    ? step
    : null;
}

export function savedOnboardingStep(
  value: unknown
): OnboardingStep | undefined {
  if (!value || typeof value !== 'object' || !('onboardingStep' in value))
    return undefined;
  return stepSchema.safeParse(value.onboardingStep).data;
}

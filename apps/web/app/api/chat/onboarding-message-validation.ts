import { validateChatMessageParts } from '@/lib/chat/attachment-policy';

/** Maximum text length per onboarding message. */
const MAX_ONBOARDING_MESSAGE_LENGTH = 4000;

/**
 * Lightweight shape check for the UIMessage payload. We deliberately don't
 * pull in the full `validateMessagesArray` from `/api/chat/route.ts` to keep
 * this handler import-light — onboarding mode has stricter caps anyway.
 *
 * Split into shape-and-parts helpers so SonarCloud's cognitive-complexity
 * budget (15) is satisfied at each layer.
 */
export function validateOnboardingMessages(messages: unknown[]): string | null {
  if (messages.length === 0) {
    return 'messages array must be non-empty';
  }
  for (let i = 0; i < messages.length; i++) {
    const shapeError = validateMessageShape(messages[i], i);
    if (shapeError) return shapeError;
    // shape check guarantees parts is an array
    const parts = (messages[i] as { parts: unknown[] }).parts;
    const attachmentError = validateChatMessageParts(parts);
    if (attachmentError) return attachmentError;
    const partsError = validateTextPartLengths(parts, i);
    if (partsError) return partsError;
  }
  return null;
}

function validateMessageShape(msg: unknown, index: number): string | null {
  if (!msg || typeof msg !== 'object') {
    return `messages[${index}] must be an object`;
  }
  const m = msg as { role?: unknown; parts?: unknown };
  // JOV-7143: the onboarding client never sends system messages; accepting
  // them let a caller inject instructions into the model's history.
  if (m.role !== 'user' && m.role !== 'assistant') {
    return `messages[${index}].role must be user/assistant`;
  }
  if (!Array.isArray(m.parts)) {
    return `messages[${index}].parts must be an array`;
  }
  return null;
}

function validateTextPartLengths(
  parts: unknown[],
  messageIndex: number
): string | null {
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if ((part as { type?: unknown }).type !== 'text') continue;
    const text = (part as { text?: unknown }).text;
    if (
      typeof text === 'string' &&
      text.length > MAX_ONBOARDING_MESSAGE_LENGTH
    ) {
      return `messages[${messageIndex}] text part exceeds ${MAX_ONBOARDING_MESSAGE_LENGTH} chars`;
    }
  }
  return null;
}

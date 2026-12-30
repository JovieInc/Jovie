import type { UIMessage } from 'ai';

import {
  CHAT_AI_REFUSED_USER_MESSAGE,
  GATEWAY_BUDGET_EXCEEDED_USER_MESSAGE,
  GATEWAY_INSUFFICIENT_FUNDS_USER_MESSAGE,
  isAiRefusalErrorCode,
  isGatewayBudgetExceededError,
  isGatewayInsufficientFundsError,
} from '@/lib/ai/gateway-errors';
import { extractUIMessageText } from '@/lib/chat/message-text';
import {
  isRecoverableToolErrorCode,
  isRecoverableToolStreamError,
  resolveToolFailurePresentation,
} from '@/lib/chat/tool-errors';
import { isSummerFailureHop, summerHopLabel } from '@/lib/ovie/summer-failure';
import type { ChatError, ChatErrorType, MessagePart } from './types';

/**
 * Cheap fingerprint for streamed part updates. Avoids JSON.stringify on the hot path.
 */
export function getPartsChangeFingerprint(parts: UIMessage['parts']): string {
  let fingerprint = `${parts.length}:`;

  for (const part of parts) {
    const type = part.type;

    if (type === 'text' || type === 'reasoning') {
      const text =
        'text' in part && typeof part.text === 'string' ? part.text : '';
      fingerprint += `${type[0]}${text.length}|`;
      continue;
    }

    if (type === 'file') {
      const url = 'url' in part && typeof part.url === 'string' ? part.url : '';
      fingerprint += `f${url.length}|`;
      continue;
    }

    if (
      typeof type === 'string' &&
      (type.startsWith('tool-') || type === 'dynamic-tool')
    ) {
      const state =
        'state' in part && typeof part.state === 'string' ? part.state : '';
      fingerprint += `${type}:${state}|`;
      continue;
    }

    fingerprint += `${type}|`;
  }

  return fingerprint;
}

/**
 * Extract text content from message parts
 */
export function getMessageText(parts: readonly MessagePart[]): string {
  return extractUIMessageText(parts);
}

/**
 * Determine the error type from an Error object.
 * Prefers structured properties (status, code, name) before falling back to message matching.
 */
/**
 * The weekly AI message limit is an expected plan state owned by
 * `ChatUsageAlert` (which carries the upgrade action). The inline error slot
 * must not repeat it.
 */
export function isWeeklyPlanLimitError(
  chatError: Pick<ChatError, 'type' | 'message'>
): boolean {
  return (
    chatError.type === 'rate_limit' &&
    /weekly AI message limit/i.test(chatError.message)
  );
}

export function getErrorType(error: Error): ChatErrorType {
  // Check structured properties first (e.g. { status, code } from API errors)
  const errorObj = error as unknown as Record<string, unknown>;
  const status = errorObj.status as number | undefined;
  const code = errorObj.code as string | undefined;

  if (error.name === 'TypeError' && error.message.includes('fetch')) {
    return 'network';
  }

  if (isRecoverableToolStreamError(error) || isRecoverableToolErrorCode(code)) {
    return 'tool';
  }

  const parsed = tryParseJsonRecord(error.message);
  const parsedErrorCode =
    typeof parsed?.errorCode === 'string' ? parsed.errorCode : undefined;
  const parsedError =
    typeof parsed?.error === 'string' ? parsed.error : undefined;

  // Auth failures must not fall through to the rate-limit regex. AI SDK
  // throws `new Error(responseText)`, so a 401 body like
  // `{"error":"Unauthorized","requestId":"..."}` is the entire message.
  if (
    status === 401 ||
    code === 'AUTH_REQUIRED' ||
    parsedErrorCode === 'AUTH_REQUIRED' ||
    (typeof parsedError === 'string' && /unauthorized/i.test(parsedError))
  ) {
    return 'unknown';
  }

  if (
    status === 429 ||
    code === 'RATE_LIMITED' ||
    parsedErrorCode === 'RATE_LIMITED'
  ) {
    return 'rate_limit';
  }

  if (typeof status === 'number' && status >= 500) {
    return 'server';
  }

  if (
    isGatewayInsufficientFundsError(error) ||
    isGatewayBudgetExceededError(error)
  ) {
    return 'server';
  }

  // Fall back to message pattern matching with word boundaries.
  // Skip JSON transport bodies — requestId UUIDs can contain `429`, and
  // "Unauthorized" must never become "Too many messages were sent".
  const msg = error.message.toLowerCase();
  if (/\b(network|fetch|offline)\b/.test(msg)) {
    return 'network';
  }
  if (!parsed && /\b(rate|limit|429)\b/.test(msg)) {
    return 'rate_limit';
  }
  if (/\b(500|5\d{2}|server)\b/.test(msg)) {
    return 'server';
  }
  return 'unknown';
}

/**
 * Get user-friendly error message based on error type
 */
export function getUserFriendlyMessage(
  type: ChatErrorType,
  retryAfter?: number,
  errorCode?: string
): string {
  if (isSummerFailureHop(errorCode))
    return `Failed at: ${summerHopLabel(errorCode)}`;
  switch (type) {
    case 'network':
      return 'Unable to connect. Please check your internet connection.';
    case 'rate_limit':
      return retryAfter
        ? `Too many requests. Please wait ${retryAfter} seconds.`
        : 'Too many requests. Please wait a moment.';
    case 'server':
      return 'We encountered a temporary issue. Please try again.';
    case 'tool':
      return (
        resolveToolFailurePresentation({
          toolName: 'action',
          errorCode,
          errorMessage: null,
        }).body ?? 'This action could not finish. You can keep chatting.'
      );
    default:
      return 'Something went wrong. Please try again.';
  }
}

/**
 * Get next step message based on error type
 */
export function getNextStepMessage(
  type: ChatErrorType,
  errorCode?: string
): string {
  if (isSummerFailureHop(errorCode))
    return `Failed at: ${summerHopLabel(errorCode)}`;
  switch (type) {
    case 'network':
      return 'Check your connection and try again';
    case 'rate_limit':
      return 'Wait a moment, then try again';
    case 'server':
      return 'Try again or contact support if this persists';
    case 'tool':
      return resolveToolFailurePresentation({
        toolName: 'action',
        errorCode,
        errorMessage: null,
      }).nextStep;
    default:
      return 'Try again or contact support';
  }
}

export function messagePartsIncludeFailedTool(
  parts: readonly MessagePart[]
): boolean {
  for (const part of parts) {
    if (
      typeof part !== 'object' ||
      part === null ||
      !('type' in part) ||
      typeof part.type !== 'string'
    ) {
      continue;
    }

    if (
      part.type === 'dynamic-tool' ||
      (part.type.startsWith('tool-') && part.type !== 'tool-invocation')
    ) {
      const state =
        'state' in part && typeof part.state === 'string' ? part.state : null;
      if (state === 'output-error') {
        return true;
      }

      if (state === 'output-available' && 'output' in part) {
        const output = part.output;
        if (
          typeof output === 'object' &&
          output !== null &&
          (output as { success?: unknown }).success === false
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

export function shouldSuppressChatPauseForToolFailure(
  error: Error,
  parts: readonly MessagePart[]
): boolean {
  return (
    messagePartsIncludeFailedTool(parts) || isRecoverableToolStreamError(error)
  );
}

interface ErrorMetadata {
  retryAfter?: number;
  errorCode?: string;
  requestId?: string;
  message?: string;
}

function isJsonLikeErrorMessage(message: string): boolean {
  const trimmed = message.trim();
  return (
    trimmed.startsWith('{') ||
    trimmed.startsWith('Error: {') ||
    trimmed.includes('"errorCode"')
  );
}

/**
 * Extracts metadata fields from a record-like source into the metadata object.
 * Overwrites existing fields if the source has valid values.
 */
function applyMetadataFields(
  metadata: ErrorMetadata,
  source: Record<string, unknown>,
  options?: { includeMessage?: boolean }
): void {
  if (
    typeof source.retryAfter === 'number' &&
    Number.isFinite(source.retryAfter)
  ) {
    metadata.retryAfter = Math.min(
      Math.max(Math.ceil(source.retryAfter), 1),
      3600
    );
  }

  if (typeof source.errorCode === 'string') {
    metadata.errorCode = source.errorCode;
  } else if (typeof source.code === 'string') {
    metadata.errorCode = source.code;
  } else if (
    typeof source.error === 'string' &&
    /unauthorized/i.test(source.error)
  ) {
    metadata.errorCode = 'AUTH_REQUIRED';
  }

  if (typeof source.requestId === 'string') {
    metadata.requestId = source.requestId;
  }

  if (
    options?.includeMessage &&
    typeof source.message === 'string' &&
    source.message.trim().length > 0
  ) {
    metadata.message = source.message.trim();
  }
}

function tryParseJsonRecord(input: string): Record<string, unknown> | null {
  const trimmedInput = input.trim();

  if (trimmedInput.startsWith('{') && trimmedInput.endsWith('}')) {
    try {
      return JSON.parse(trimmedInput) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  const jsonStart = trimmedInput.indexOf('{');
  const jsonEnd = trimmedInput.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd === -1 || jsonEnd <= jsonStart) {
    return null;
  }

  const maybeJson = trimmedInput.slice(jsonStart, jsonEnd + 1);
  try {
    return JSON.parse(maybeJson) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function extractErrorMetadata(error: Error): ErrorMetadata {
  const metadata: ErrorMetadata = {};

  applyMetadataFields(metadata, error as unknown as Record<string, unknown>);

  const parsedJsonMessage = tryParseJsonRecord(error.message);
  if (parsedJsonMessage) {
    applyMetadataFields(metadata, parsedJsonMessage, { includeMessage: true });
  }

  return metadata;
}

export function getPreferredErrorMessage(
  error: Error,
  type: ChatErrorType,
  metadata: ErrorMetadata
): string {
  if (isAiRefusalErrorCode(metadata.errorCode)) {
    return CHAT_AI_REFUSED_USER_MESSAGE;
  }

  if (isGatewayInsufficientFundsError(error)) {
    return GATEWAY_INSUFFICIENT_FUNDS_USER_MESSAGE;
  }

  if (isGatewayBudgetExceededError(error)) {
    return GATEWAY_BUDGET_EXCEEDED_USER_MESSAGE;
  }

  if (metadata.message) {
    return metadata.message;
  }

  const rawMessage = error.message?.trim();
  if (!rawMessage) {
    return getUserFriendlyMessage(
      type,
      metadata.retryAfter,
      metadata.errorCode
    );
  }

  if (isJsonLikeErrorMessage(rawMessage)) {
    return getUserFriendlyMessage(
      type,
      metadata.retryAfter,
      metadata.errorCode
    );
  }

  return rawMessage;
}

/** Index of the last assistant message, or -1. */
export function findLastAssistantIndex(
  messages: readonly { id: string; role: string }[]
): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') return i;
  }
  return -1;
}

export function quoteDocumentSelection(
  title: string,
  text: string,
  draft: string
) {
  const quote = text
    .split(/\r?\n/)
    .map(line => `> ${line}`)
    .join('\n');
  return `From “${title}”:\n${quote}\n\n${draft}`;
}

/** A retry belongs to the user prompt preceding this reply, even in history. */
export function promptForTurn(
  messages: readonly {
    readonly role: string;
    readonly parts: readonly MessagePart[];
  }[],
  index: number
) {
  if (messages[index]?.role !== 'assistant') return undefined;
  for (let i = index - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role !== 'user') continue;
    const prompt = getMessageText(message.parts);
    return prompt.trim() ? prompt : undefined;
  }
  return undefined;
}

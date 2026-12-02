/**
 * Size cap for tool outputs stored with a chat message. Oversized outputs
 * are cut to a summary so a reopened chat stays light, but a display card
 * (summer.ops-card.v1) is kept whenever it fits, because it is what the
 * reopened chat draws.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function extractSummary(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  for (const key of ['summary', 'title', 'message', 'error']) {
    if (typeof value[key] === 'string' && value[key].trim().length > 0) {
      return value[key].trim();
    }
  }

  return undefined;
}

/** Max serialized bytes for a persisted tool output payload. */
export const PERSISTED_TOOL_OUTPUT_MAX_BYTES = 16 * 1024;

function measureSerializedBytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function pickRefetchableId(
  output: Record<string, unknown>
): string | undefined {
  for (const key of [
    'releaseId',
    'generationId',
    'id',
    'merchCardId',
    'conversationId',
  ]) {
    const value = output[key];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }

  return undefined;
}

export function capPersistedToolOutput(
  output: Record<string, unknown> | undefined,
  toolName?: string
): Record<string, unknown> | undefined {
  if (!output) {
    return output;
  }

  if (measureSerializedBytes(output) <= PERSISTED_TOOL_OUTPUT_MAX_BYTES) {
    return output;
  }

  const refetchableId = pickRefetchableId(output);
  const summary =
    extractSummary(output) ??
    (typeof output.message === 'string' ? output.message : undefined) ??
    'Tool output truncated for storage.';

  const truncated = {
    success: output.success,
    truncated: true,
    summary,
    ...(refetchableId ? { refetchableId } : {}),
    originalBytes: measureSerializedBytes(output),
    ...(toolName === 'createMerch' || toolName === 'previewMerchOptions'
      ? {
          merchDesignCount: Array.isArray(output.designs)
            ? output.designs.length
            : 0,
        }
      : {}),
  };
  // A display card (summer.ops-card.v1) is what the reopened chat draws, so
  // keep it whenever it fits on its own; the rest of the output can go.
  const card = output.card;
  if (
    isRecord(card) &&
    measureSerializedBytes({ ...truncated, card }) <=
      PERSISTED_TOOL_OUTPUT_MAX_BYTES
  ) {
    return { ...truncated, card };
  }
  return truncated;
}

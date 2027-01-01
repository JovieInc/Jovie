import type { UIMessage } from 'ai';
import { extractUIMessageText } from '@/lib/chat/message-text';
import {
  type PersistedToolEvent,
  toolEventToMessagePart,
} from '@/lib/chat/tool-events';

/** Newest saved rows replayed to the model when a turn continues a chat. */
export const SAVED_HISTORY_MAX_ROWS = 40;
/** Saved text replayed per turn; the newest rows win. */
export const SAVED_HISTORY_MAX_CHARS = 60_000;

/** One saved chat row, oldest first. */
export interface SavedChatRow {
  readonly id: string;
  readonly role: string;
  readonly content: string;
  readonly turnId?: string | null;
  readonly toolCalls?: readonly PersistedToolEvent[];
}

function messageText(message: UIMessage): string {
  return extractUIMessageText(
    message.parts as Array<{ type: string; text?: string }>
  ).trim();
}

/**
 * Turns saved rows into model history. The turn being answered is left out
 * because the caller holds it as sent, with its attachments. Only finished
 * tool results are replayed: a call without a result is rejected by providers.
 */
export function savedRowsToHistory(
  rows: readonly SavedChatRow[],
  currentTurnId: string
): UIMessage[] {
  const history: UIMessage[] = [];
  let remaining = SAVED_HISTORY_MAX_CHARS;

  for (const row of [...rows].reverse()) {
    if (row.turnId === currentTurnId) continue;
    if (row.role !== 'user' && row.role !== 'assistant') continue;

    const toolParts = (row.toolCalls ?? [])
      .map(toolEventToMessagePart)
      .filter(part => part.state === 'output-available');
    const parts: UIMessage['parts'] = [
      ...toolParts,
      ...(row.content.trim()
        ? [{ type: 'text' as const, text: row.content }]
        : []),
    ];
    if (parts.length === 0) continue;

    remaining -= row.content.length;
    if (remaining < 0 && history.length > 0) break;
    history.unshift({ id: row.id, role: row.role, parts });
  }

  return history;
}

/**
 * The saved conversation, not the browser, decides what came before a message.
 *
 * The browser only sends what its chat client still holds, and that is empty
 * after a reload, after opening an older chat, and after the first reply of a
 * new chat (adopting the server's conversation id rebuilds the client). Jovie
 * then answered "yes" as if it opened the conversation.
 *
 * Turns the browser still holds are kept as sent, since they carry attachments
 * and live tool parts; every earlier saved turn goes in front of them.
 */
export function restoreEarlierTurns(input: {
  readonly saved: readonly UIMessage[];
  readonly sent: readonly UIMessage[];
}): UIMessage[] {
  const { saved, sent } = input;
  const currentIndex = sent.findLastIndex(message => message.role === 'user');
  if (saved.length === 0 || currentIndex === -1) return [...sent];

  const heldUserTurns = sent
    .slice(0, currentIndex)
    .filter(message => message.role === 'user');
  const firstHeld = heldUserTurns[0];
  // Nothing before this message in the browser: the saved chat is the history.
  if (!firstHeld) return [...saved, ...sent.slice(currentIndex)];

  const heldText = messageText(firstHeld);
  const savedUserIndexes = saved.flatMap((message, index) =>
    message.role === 'user' ? [index] : []
  );
  const matches = (index: number | undefined): index is number => {
    const candidate = index === undefined ? undefined : saved[index];
    return candidate !== undefined && messageText(candidate) === heldText;
  };
  // Same distance from the end first, so a repeated "yes" lines up with itself.
  const aligned = savedUserIndexes.at(-heldUserTurns.length);
  const overlap = matches(aligned)
    ? aligned
    : savedUserIndexes.findLast(index => matches(index));

  // A held turn that was never saved (its send failed) follows the saved ones.
  return [...saved.slice(0, overlap ?? saved.length), ...sent];
}

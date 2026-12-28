import {
  decodeToolEvents,
  encodeToolEvents,
  toolEventToMessagePart,
} from '@/lib/chat/tool-events';
import { filmMessageText, restoredFilms } from './chat-films';
import type { ChatTimelineServerMessage } from './timeline/chat-timeline';
import type { MessagePart } from './types';

export function extractPersistableToolCalls(parts: readonly MessagePart[]) {
  return encodeToolEvents(parts);
}

export function hydratePersistedMessageParts(
  content: string,
  toolCalls: unknown
): MessagePart[] {
  const parts: MessagePart[] = [];

  if (content.length > 0) {
    parts.push({ type: 'text', text: content });
  }

  const decoded = decodeToolEvents(toolCalls);
  if (decoded.events.length === 0) {
    return parts;
  }

  return parts.concat(
    decoded.events.map(event => ({
      ...toolEventToMessagePart(event),
      ...(decoded.source === 'v2'
        ? {
            persistedToolReceipt: {
              operationKey: event.toolCallId,
              state:
                event.state === 'succeeded'
                  ? ('succeeded' as const)
                  : ('unknown' as const),
              persisted: true,
            },
          }
        : {}),
    }))
  );
}

export function hydrateTimelineMessage(msg: {
  id: string;
  role: string;
  content: string;
  toolCalls?: unknown;
  createdAt: string;
  clientMessageId?: string | null;
  turnId?: string | null;
  requestId?: string | null;
}): ChatTimelineServerMessage {
  const films = msg.role === 'user' ? restoredFilms(msg.clientMessageId) : [];
  return {
    id: msg.id,
    role: msg.role as 'user' | 'assistant',
    parts: [
      ...hydratePersistedMessageParts(
        filmMessageText(msg.content, films),
        msg.toolCalls
      ),
      ...films,
    ],
    createdAt: new Date(msg.createdAt),
    clientMessageId: msg.clientMessageId ?? null,
    turnId: msg.turnId ?? null,
    requestId: msg.requestId ?? null,
  };
}

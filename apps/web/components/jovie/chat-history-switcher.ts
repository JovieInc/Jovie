import { toSidebarThread } from '@/components/shell/SidebarThreadsSection';
import { APP_ROUTES } from '@/constants/routes';
import { COPY_FALLBACKS } from '@/data/copyFallbacks';
import type { ChatConversation } from '@/lib/queries/useChatConversationsQuery';

// JOV-16959 uses sentence case across the chat header and contextual rail.
export const NEW_CHAT_LABEL = 'New chat';
export const FILTER_CHATS_LABEL = 'Filter chats';
export const CHAT_HISTORY_EMPTY = 'No chats yet';
export const CHAT_HISTORY_NO_MATCH = 'No matching chats';
export const CHAT_HISTORY_ERROR = "Couldn't load chats";

export interface ChatHistoryRow {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly updatedAt: string;
  readonly unread: boolean;
  readonly active: boolean;
}

/**
 * Map conversations into sidebar rows, newest first. A row is unread only
 * when this browser has a read baseline (the sidebar seeds one), so a first
 * visit never paints every row with a dot.
 */
export function buildChatHistoryRows(
  conversations: readonly ChatConversation[],
  {
    activeId,
    readAtById,
  }: {
    readonly activeId: string | null;
    readonly readAtById: Readonly<Record<string, string>>;
  }
): ChatHistoryRow[] {
  const hasReadBaseline = Object.keys(readAtById).length > 0;

  return [...conversations]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .map(conversation => {
      const thread = toSidebarThread(conversation, {
        activeThreadId: activeId,
        readAt: readAtById[conversation.id] ?? null,
      });

      return {
        id: thread.id,
        title: thread.title || COPY_FALLBACKS.conversation,
        href: thread.href ?? '',
        updatedAt: thread.updatedAt,
        unread: hasReadBaseline && Boolean(thread.unread),
        active: thread.id === activeId,
      };
    });
}

/** Case-insensitive title match; every whitespace-separated term must appear. */
export function chatHistoryRowMatches(title: string, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = title.toLowerCase();
  return terms.every(term => haystack.includes(term));
}

export function getChatHistoryEmptyMessage({
  query,
  isError,
}: {
  readonly query: string;
  readonly isError: boolean;
}): string {
  if (isError) return CHAT_HISTORY_ERROR;
  return query.trim() ? CHAT_HISTORY_NO_MATCH : CHAT_HISTORY_EMPTY;
}

/**
 * Conversation id in a chat thread path (`/app/chat/{id}`), or null. A chat
 * created in place writes its id into the address bar without a Next.js
 * navigation, so the page's own prop can still be empty; the URL is the truth.
 */
export function getChatThreadIdFromPath(
  pathname: string | null | undefined
): string | null {
  const prefix = `${APP_ROUTES.CHAT}/`;
  if (!pathname?.startsWith(prefix)) return null;
  const segment = pathname.slice(prefix.length).split('/')[0];
  if (!segment) return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

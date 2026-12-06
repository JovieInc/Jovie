'use client';

import { useQuery } from '@tanstack/react-query';
import { FREQUENT_BACKGROUND_CACHE } from './cache-strategies';
import { fetchWithTimeout } from './fetch';
import { queryKeys } from './keys';

export interface ChatConversation {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  latestMessageRole?: 'user' | 'assistant' | 'system' | null;
  latestTurnStatus?:
    | 'reserved'
    | 'running'
    | 'streaming'
    | 'completed'
    | 'failed_tool_unavailable'
    | 'failed_model_error'
    | 'failed_timeout'
    | 'failed_network'
    | 'canceled'
    | null;
}

interface ConversationsResponse {
  conversations: ChatConversation[];
}

interface ConversationsOptions {
  /** Consumers control display limits; the shared cache always fetches 50. */
  limit?: number;
  enabled?: boolean;
}

async function fetchConversations(
  signal?: AbortSignal
): Promise<ChatConversation[]> {
  const response = await fetchWithTimeout<ConversationsResponse>(
    '/api/chat/conversations?limit=50',
    { signal }
  );
  return response.conversations ?? [];
}

/**
 * Query hook for fetching chat conversation history.
 *
 * @example
 * ```tsx
 * const { data: conversations, isLoading } = useChatConversationsQuery();
 * ```
 */
export function useChatConversationsQuery({
  enabled = true,
}: ConversationsOptions = {}) {
  return useQuery({
    // Shell consumers share one request and trim the canonical history for display.
    queryKey: queryKeys.chat.conversations(),
    queryFn: ({ signal }) => fetchConversations(signal),
    enabled,
    ...FREQUENT_BACKGROUND_CACHE,
  });
}

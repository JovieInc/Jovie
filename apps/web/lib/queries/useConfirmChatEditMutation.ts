'use client';

/**
 * Mutation hook for confirming a chat-driven profile edit.
 *
 * Used by ProfileEditPreviewCard to apply profile changes
 * suggested by the AI chat assistant.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createMutationFn, FetchError } from './fetch';
import { queryKeys } from './keys';
import { handleMutationError } from './mutation-utils';

export interface ConfirmChatEditInput {
  profileId: string;
  field: 'displayName' | 'bio' | 'genres';
  newValue: string | string[];
  /** The value the card showed as current; a newer one is refused, not lost. */
  expectedValue?: string | null;
  conversationId?: string;
  messageId?: string;
}

export interface ConfirmChatEditResponse {
  success: boolean;
  /** Whether visitors can open the page after this save. */
  isPublic?: boolean;
}

/** The newer value behind a refused stale draft, or null for other errors. */
export function staleProposalValue(
  error: unknown
): { readonly currentValue: string | null } | null {
  if (!(error instanceof FetchError) || error.status !== 409) return null;
  if (error.parsedBody?.code !== 'STALE_PROPOSAL') return null;
  const { currentValue } = error.parsedBody;
  return {
    currentValue: typeof currentValue === 'string' ? currentValue : null,
  };
}

export function useConfirmChatEditMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createMutationFn<ConfirmChatEditInput, ConfirmChatEditResponse>(
      '/api/chat/confirm-edit',
      'POST'
    ),
    onSuccess: () => {
      // Invalidate profile to reflect the applied edit
      queryClient.invalidateQueries({
        queryKey: queryKeys.user.profile(),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.chat.conversations(),
      });
    },
    onError: error => {
      // The card shows the newer value and asks again; nothing failed.
      if (staleProposalValue(error)) return;
      handleMutationError(error, 'Failed to apply edit');
    },
  });
}

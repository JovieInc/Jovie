'use client';

import { useCallback, useState } from 'react';
import { usePreviewPanelContext } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { toast } from '@/components/feedback';
import { resolveBioText } from '@/lib/ai/tools/bio-text';
import {
  dismissProposal,
  isProposalDismissed,
  isProposalSaved,
  markProposalSaved,
  undismissProposal,
  unmarkProposalSaved,
} from '@/lib/chat/proposal-dismiss-ledger';
import {
  type ProposalDraftMemory,
  readProposalDraft,
  rememberProposalDraft,
} from '@/lib/chat/proposal-draft-memory';
import {
  staleProposalValue,
  useConfirmChatEditMutation,
} from '@/lib/queries/useConfirmChatEditMutation';

export interface ProfileEditPreview {
  field: 'displayName' | 'bio' | 'genres';
  fieldLabel: string;
  currentValue: string | string[] | null;
  newValue: string | string[];
  reason?: string;
  /** Provenance: the public URL the value was imported from. */
  sourceUrl?: string;
  /** Provenance: page title at the source URL. */
  sourceTitle?: string;
}

const FIELD_NOUN: Record<ProfileEditPreview['field'], string> = {
  bio: 'bio',
  displayName: 'name',
  genres: 'genres',
};

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

interface ProfileEditDraftInput {
  readonly preview: ProfileEditPreview;
  readonly profileId: string;
  readonly toolCallId?: string;
  readonly onApply?: () => void;
  readonly onCancel?: () => void;
}

/**
 * One drafted profile edit: what the artist decided, their own wording, and
 * the way back from a save. The card only draws it.
 */
export function useProfileEditDraft({
  preview,
  profileId,
  toolCallId,
  onApply,
  onCancel,
}: ProfileEditDraftInput) {
  const proposalId = toolCallId ? `${profileId}:${toolCallId}` : undefined;
  const [applied, setApplied] = useState(() => isProposalSaved(proposalId));
  const [cancelled, setCancelled] = useState(() =>
    isProposalDismissed(proposalId)
  );
  const [savedPublic, setSavedPublic] = useState<boolean | undefined>();
  const [edited, setEditedState] = useState<string | null>(
    () => readProposalDraft(proposalId).text ?? null
  );
  const setEdited = (next: string | null) => {
    setEditedState(next);
    rememberProposalDraft(proposalId, { text: next ?? undefined });
  };
  /** Unfinished typing, kept in case a phone reloads the page. */
  const rememberTyping = (text: string) =>
    rememberProposalDraft(proposalId, { text: text.trim() || undefined });
  // Set when the saved value moved on after this draft was written.
  const [newer, setNewer] = useState<{
    readonly currentValue: string | null;
  } | null>(null);
  // The value this save replaced, so the artist can go back to it.
  const [replaced, setReplacedState] = useState(
    () => readProposalDraft(proposalId).replaced
  );
  const setReplaced = useCallback(
    (next: ProposalDraftMemory['replaced']) => {
      setReplacedState(next);
      rememberProposalDraft(proposalId, { replaced: next });
    },
    [proposalId]
  );

  const confirmEdit = useConfirmChatEditMutation();
  const previewPanel = usePreviewPanelContext();

  const noun = FIELD_NOUN[preview.field];
  const proposedValue =
    preview.field === 'bio' && typeof preview.newValue === 'string'
      ? resolveBioText(preview.newValue)
      : preview.newValue;
  const shownValue = edited ?? proposedValue;
  const currentValue = newer ? newer.currentValue : preview.currentValue;

  /** Instantly update the sidebar preview if it is open. */
  const showInPanel = useCallback(
    (value: string) => {
      if (!previewPanel?.previewData || preview.field === 'genres') return;
      previewPanel.setPreviewData({
        ...previewPanel.previewData,
        [preview.field]: value,
      });
    },
    [previewPanel, preview.field]
  );

  const apply = useCallback(() => {
    confirmEdit.mutate(
      {
        profileId,
        field: preview.field,
        // An untouched import keeps its trust fence for the server to check.
        newValue: edited ?? preview.newValue,
        ...(Array.isArray(currentValue) ? {} : { expectedValue: currentValue }),
      },
      {
        onSuccess: result => {
          setApplied(true);
          setSavedPublic(result?.isPublic);
          markProposalSaved(proposalId);
          toast.success(`${capitalize(noun)} saved`);

          const savedText = edited ?? proposedValue;
          if (typeof savedText === 'string') {
            showInPanel(savedText);
            // A name cannot be cleared, so there is nothing to go back to.
            const before = typeof currentValue === 'string' ? currentValue : '';
            if (before || preview.field === 'bio') {
              setReplaced({ before, saved: savedText.trim() });
            }
          }

          onApply?.();
        },
        onError: error => {
          const stale = staleProposalValue(error);
          if (stale) setNewer(stale);
        },
      }
    );
  }, [
    profileId,
    preview,
    proposedValue,
    edited,
    currentValue,
    noun,
    proposalId,
    onApply,
    confirmEdit,
    showInPanel,
    setReplaced,
  ]);

  /** Puts the replaced value back, unless something newer was saved since. */
  const undoSave = useCallback(() => {
    if (!replaced) return;
    confirmEdit.mutate(
      {
        profileId,
        field: preview.field,
        newValue: replaced.before,
        expectedValue: replaced.saved,
      },
      {
        onSuccess: () => {
          setApplied(false);
          setReplaced(undefined);
          unmarkProposalSaved(proposalId);
          showInPanel(replaced.before);
          toast.success(`Your earlier ${noun} is back`);
        },
        onError: error => {
          if (!staleProposalValue(error)) return;
          // A newer edit is live, so this save is no longer the one to undo.
          setReplaced(undefined);
          toast.error(`Your ${noun} changed again, so nothing was undone.`);
        },
      }
    );
  }, [
    replaced,
    confirmEdit,
    profileId,
    preview.field,
    proposalId,
    showInPanel,
    setReplaced,
    noun,
  ]);

  const discard = useCallback(() => {
    setCancelled(true);
    dismissProposal(proposalId);
    onCancel?.();
  }, [onCancel, proposalId]);

  const undoDiscard = useCallback(() => {
    setCancelled(false);
    undismissProposal(proposalId);
  }, [proposalId]);

  return {
    noun,
    applied,
    cancelled,
    savedPublic,
    edited,
    setEdited,
    rememberTyping,
    shownValue,
    currentValue,
    /** True when a newer saved value must be read before this one replaces it. */
    isStale: newer !== null,
    isPending: confirmEdit.isPending,
    apply,
    undoSave: replaced ? undoSave : undefined,
    discard,
    undoDiscard,
  };
}

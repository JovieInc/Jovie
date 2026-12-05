import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';

export type CreatorDocumentsWorkspaceProps = Readonly<{
  creatorProfileId: string;
  initialDocuments: readonly CreatorDocumentListItem[];
  initialDocumentId?: string | null;
  initialNextCursor?: string | null;
  initialLoadFailed?: boolean;
  onUnsavedDraftChange?: (hasDraft: boolean) => void;
  onDiscardDraftsReady?: (discard: (() => void) | null) => void;
}>;

export const DOCUMENT_DRAFT_KEY_PREFIX = 'jovie:creator-document-draft:v1:';
export const IDEA_DRAFT_KEY_PREFIX = 'jovie:creator-idea-draft:v1:';

export type EditorStatus =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'claim-saved'
  | 'reviewed'
  | 'approved'
  | 'evidence-incomplete'
  | 'claim-ineligible'
  | 'conflict'
  | 'error';

export type IdeaStatus = 'idle' | 'saving' | 'error';

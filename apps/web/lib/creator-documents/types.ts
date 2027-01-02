import type { CreatorDocumentContent } from '@/lib/db/schema/creator-documents';
import { richTextDocumentSchema } from '@/lib/rich-text/document';

export type CreatorDocumentListItem = {
  readonly id: string;
  readonly title: string;
  readonly kind: 'idea' | 'research' | 'script';
  readonly stage:
    | 'private_draft'
    | 'evidence_review'
    | 'creator_approved'
    | 'capture_ready';
  readonly releaseId?: string | null;
  readonly canDelete?: boolean;
  readonly isVoiceAndBrand?: true;
  readonly currentRevision: number;
  readonly content: CreatorDocumentContent;
  readonly plainText: string;
  readonly updatedAt: string;
};

export type CreatorDocumentPage = {
  readonly documents: readonly CreatorDocumentListItem[];
  readonly nextCursor: string | null;
};

export const DOCUMENT_DRAFT_KEY_PREFIX = 'jovie:creator-document-draft:v1:';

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
  | 'save-error'
  | 'error';

export type ClaimKind = 'fact' | 'inference' | 'opinion' | 'anecdote';
export type EvidenceState = 'supported' | 'contested' | 'unresolved';

const STATUS_LABELS: Record<Exclude<EditorStatus, 'idle'>, string> = {
  saving: 'Saving…',
  saved: 'Saved as a new revision',
  'claim-saved': 'Claim added to this revision',
  reviewed: 'Evidence review complete',
  approved: 'Approved for capture',
  'evidence-incomplete': 'Resolve or source every factual claim, then retry.',
  'claim-ineligible': 'The revision changed or that source is not available.',
  conflict: 'Revision changed. Reload before continuing.',
  'save-error': 'Not saved. Your edits are still here.',
  error: 'Action failed. Retry safely.',
};

export function editorStatusLabel(
  status: EditorStatus,
  isDirty: boolean
): string {
  if (status !== 'idle') return STATUS_LABELS[status];
  return isDirty ? 'Unsaved changes' : 'Private document';
}

interface DocumentDraft {
  readonly edit:
    | (Pick<
        CreatorDocumentListItem,
        'title' | 'kind' | 'content' | 'plainText'
      > & { readonly baseRevision: number })
    | null;
  readonly claim: Readonly<{
    claimText?: string;
    claimKind?: ClaimKind;
    evidenceState?: EvidenceState;
    sourceRecordId?: string;
    claimIdempotencyKey?: string;
  }>;
}

const DOCUMENT_KINDS = ['idea', 'research', 'script'] as const;
const CLAIM_KINDS = ['fact', 'inference', 'opinion', 'anecdote'] as const;
const EVIDENCE_STATES = ['supported', 'contested', 'unresolved'] as const;

const text = (value: unknown) =>
  typeof value === 'string' ? value : undefined;

function readEdit(draft: Record<string, unknown>): DocumentDraft['edit'] {
  const title = text(draft.title);
  const kind = DOCUMENT_KINDS.find(value => value === draft.kind);
  const content = richTextDocumentSchema.safeParse(draft.content);
  const plainText = text(draft.plainText);
  const baseRevision = Number(draft.baseRevision);
  if (
    title === undefined ||
    !kind ||
    !content.success ||
    plainText === undefined ||
    !Number.isInteger(draft.baseRevision) ||
    baseRevision <= 0
  ) {
    return null;
  }
  return { title, kind, content: content.data, plainText, baseRevision };
}

/** Reads an unsaved draft, ignoring malformed or unavailable browser storage. */
export function readDocumentDraft(documentId: string): DocumentDraft {
  try {
    const raw = globalThis.sessionStorage.getItem(
      `${DOCUMENT_DRAFT_KEY_PREFIX}${documentId}`
    );
    if (raw) {
      const draft = JSON.parse(raw) as Record<string, unknown>;
      return {
        edit: readEdit(draft),
        claim: {
          claimText: text(draft.claimText),
          claimKind: CLAIM_KINDS.find(value => value === draft.claimKind),
          evidenceState: EVIDENCE_STATES.find(
            value => value === draft.evidenceState
          ),
          sourceRecordId: text(draft.sourceRecordId),
          claimIdempotencyKey: text(draft.claimIdempotencyKey),
        },
      };
    }
  } catch {
    // Fall through to an empty draft.
  }
  return { edit: null, claim: {} };
}

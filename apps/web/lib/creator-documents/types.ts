import type {
  CreatorDocumentContent,
  CreatorDocumentRevision,
} from '@/lib/db/schema/creator-documents';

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

export type CreatorDocumentRevisionSummary = Pick<
  CreatorDocumentRevision,
  'revision' | 'title' | 'authorKind'
> & { readonly createdAt: string };

export type CreatorDocumentHistoryPage = {
  readonly revisions: readonly CreatorDocumentRevisionSummary[];
  readonly nextBefore: number | null;
};

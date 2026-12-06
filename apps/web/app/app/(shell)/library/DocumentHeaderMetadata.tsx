'use client';

import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import { DocumentReleasePicker } from './DocumentReleasePicker';

const stageLabels = {
  private_draft: 'Private Draft',
  evidence_review: 'Evidence Review',
  creator_approved: 'Creator Approved',
  capture_ready: 'Capture Ready',
} satisfies Record<CreatorDocumentListItem['stage'], string>;

export function DocumentHeaderMetadata({
  document,
  onReleaseChanged,
}: Readonly<{
  document: CreatorDocumentListItem;
  onReleaseChanged: (releaseId: string | null) => void;
}>) {
  return (
    <>
      <DocumentReleasePicker
        documentId={document.id}
        releaseId={document.releaseId ?? null}
        onChange={onReleaseChanged}
      />
      <div className='grid grid-cols-2 gap-x-3 gap-y-1 border-y border-subtle py-2 text-xs text-secondary-token'>
        <span>Stage</span>
        <span className='text-right'>{stageLabels[document.stage]}</span>
        <span>Revision</span>
        <span className='text-right'>R{document.currentRevision}</span>
        <span>Evidence</span>
        <span className='text-right'>
          {document.stage === 'private_draft'
            ? 'Open for review'
            : 'Ledger frozen'}
        </span>
        <span>Capture</span>
        <span className='text-right'>
          {document.stage === 'capture_ready'
            ? `R${document.currentRevision} handed to capture`
            : 'Not handed off'}
        </span>
      </div>
    </>
  );
}

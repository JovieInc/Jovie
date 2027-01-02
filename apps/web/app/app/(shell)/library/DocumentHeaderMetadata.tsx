'use client';

import { Circle } from 'lucide-react';
import { FixedChoiceField } from '@/app/app/(shell)/FixedChoiceField';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import { DocumentReleasePicker } from './DocumentReleasePicker';

const stageLabels = {
  private_draft: 'Private draft',
  evidence_review: 'Evidence review',
  creator_approved: 'Creator approved',
  capture_ready: 'Capture ready',
} satisfies Record<CreatorDocumentListItem['stage'], string>;

const updatedDateFormat = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

export function DocumentHeaderMetadata({
  document,
  kind,
  onKindChange,
  onReleaseChanged,
}: Readonly<{
  document: CreatorDocumentListItem;
  kind: CreatorDocumentListItem['kind'];
  onKindChange: (kind: CreatorDocumentListItem['kind']) => void;
  onReleaseChanged: (releaseId: string | null) => void;
}>) {
  const updatedDate = new Date(document.updatedAt);
  return (
    <section
      aria-label='Document Properties'
      className='flex flex-wrap items-center gap-x-4 gap-y-1 text-app text-secondary-token'
    >
      <FixedChoiceField
        id={`document-type-${document.id}`}
        label='Document Type'
        value={kind}
        options={['idea', 'research', 'script']}
        labels={{ idea: 'Idea', research: 'Research', script: 'Script' }}
        onValueChange={onKindChange}
      />
      <span className='inline-flex items-center gap-1.5'>
        <Circle className='size-3' aria-hidden />
        {stageLabels[document.stage]}
      </span>
      <span className='tabular-nums'>R{document.currentRevision}</span>
      <div className='flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1'>
        {Number.isFinite(updatedDate.getTime()) ? (
          <time className='tabular-nums' dateTime={document.updatedAt}>
            Updated {updatedDateFormat.format(updatedDate)}
          </time>
        ) : null}
        <DocumentReleasePicker
          documentId={document.id}
          releaseId={document.releaseId ?? null}
          onChange={onReleaseChanged}
        />
      </div>
    </section>
  );
}

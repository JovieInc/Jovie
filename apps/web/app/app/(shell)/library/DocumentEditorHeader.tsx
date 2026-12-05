import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import { capitalizeFirst } from '@/lib/utils/string-utils';
import { DocumentVersionStrip } from './DocumentVersionStrip';

/** Calm editor chrome: breadcrumb with version indicator, large title, meta line. */
export function DocumentEditorHeader({
  document,
  kind,
  title,
  metaText,
  onTitleChange,
}: Readonly<{
  document: Pick<CreatorDocumentListItem, 'id' | 'currentRevision'>;
  kind: CreatorDocumentListItem['kind'];
  title: string;
  metaText: string;
  onTitleChange: (value: string) => void;
}>) {
  return (
    <>
      <nav
        aria-label='Document Breadcrumb'
        className='flex items-center gap-1.5 text-2xs text-tertiary-token'
      >
        <span>Library</span>
        <span aria-hidden='true'>/</span>
        <span>{capitalizeFirst(kind)}</span>
        <span
          className='ml-auto tabular-nums text-secondary-token'
          data-testid='document-version-indicator'
        >
          R{document.currentRevision}
        </span>
      </nav>
      <input
        aria-label='Document Title'
        value={title}
        onChange={event => onTitleChange(event.target.value)}
        className='w-full bg-transparent text-2xl font-semibold tracking-tight text-primary-token outline-none focus-visible:outline-2 focus-visible:outline-offset-2'
      />
      <p
        className='text-xs tabular-nums text-tertiary-token'
        data-testid='document-meta-line'
      >
        {metaText}
      </p>
      <DocumentVersionStrip
        documentId={document.id}
        currentRevision={document.currentRevision}
      />
    </>
  );
}

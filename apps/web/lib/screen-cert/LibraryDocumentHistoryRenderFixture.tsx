'use client';

import '@/styles/system-b-app.css';
import { CreatorDocumentsWorkspace } from '@/app/app/(shell)/library/CreatorDocumentsWorkspace';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';

const document: CreatorDocumentListItem = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Release announcement',
  kind: 'idea',
  stage: 'private_draft',
  currentRevision: 2,
  content: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Announce the single on Friday.' }],
      },
    ],
  },
  plainText: 'Announce the single on Friday.',
  updatedAt: '2026-11-30T14:00:00.000Z',
};

function DocumentPanel() {
  const panel = useRightPanel();
  return <div className='min-w-0 lg:shrink-0'>{panel}</div>;
}

export function LibraryDocumentHistoryRenderFixture() {
  return (
    <div
      data-testid='library-document-history-render-fixture'
      className='flex min-h-screen flex-col bg-base text-primary-token lg:flex-row'
    >
      <RightPanelProvider>
        <CreatorDocumentsWorkspace
          creatorProfileId='22222222-2222-4222-8222-222222222222'
          initialDocuments={[document]}
          initialDocumentId={document.id}
        />
        <DocumentPanel />
      </RightPanelProvider>
    </div>
  );
}

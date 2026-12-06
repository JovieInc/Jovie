'use client';

import '@/styles/system-b-app.css';
import { CreatorDocumentsWorkspace } from '@/app/app/(shell)/library/CreatorDocumentsWorkspace';
import { document } from '@/app/app/(shell)/library/creator-document-test-fixture';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';

function DocumentPanel() {
  return useRightPanel();
}

export function LibraryDocumentsRenderFixture() {
  return (
    <RightPanelProvider>
      <div
        className='flex min-h-dvh'
        data-testid='library-documents-render-fixture'
      >
        <CreatorDocumentsWorkspace
          creatorProfileId='voice-and-brand-fixture'
          initialDocuments={[
            { ...document, title: 'Release notes' },
            {
              ...document,
              id: '20000000-0000-4000-8000-000000000002',
              title: 'Voice and brand',
              isVoiceAndBrand: true,
            },
          ]}
        />
        <DocumentPanel />
      </div>
    </RightPanelProvider>
  );
}

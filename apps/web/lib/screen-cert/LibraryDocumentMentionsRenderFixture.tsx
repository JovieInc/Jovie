'use client';

import '@/styles/system-b-app.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { CreatorDocumentsWorkspace } from '@/app/app/(shell)/library/CreatorDocumentsWorkspace';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { queryKeys } from '@/lib/queries/keys';
import { richTextDocumentSchema } from '@/lib/rich-text/document';
import { richTextDocumentToPlainText } from '@/lib/rich-text/extensions';

const release: ReleaseViewModel = {
  id: 'fixture-document-release',
  profileId: 'fixture-document-creator',
  title: 'Night Drive',
  slug: 'night-drive',
  smartLinkPath: '/renders/streams-latest',
  status: 'released',
  releaseType: 'single',
  isExplicit: false,
  totalTracks: 1,
  providers: [],
};

const content = richTextDocumentSchema.parse({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Pitch ' },
        {
          type: 'entityMention',
          attrs: { kind: 'release', id: release.id, label: 'Original Title' },
        },
        { type: 'text', text: ' to ' },
        {
          type: 'entityMention',
          attrs: { kind: 'dsp', id: 'spotify', label: 'Spotify' },
        },
        { type: 'text', text: ' before Friday.' },
      ],
    },
  ],
});

const document: CreatorDocumentListItem = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Release Pitch',
  kind: 'idea',
  stage: 'private_draft',
  currentRevision: 1,
  content,
  plainText: richTextDocumentToPlainText(content),
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function DocumentPanel() {
  return useRightPanel();
}

export function LibraryDocumentMentionsRenderFixture() {
  const [client] = useState(() => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.releases.matrix(release.profileId), [
      release,
    ]);
    return queryClient;
  });

  return (
    <QueryClientProvider client={client}>
      <RightPanelProvider>
        <div
          data-testid='library-document-mentions-render-fixture'
          className='flex h-dvh bg-base text-primary-token'
        >
          <CreatorDocumentsWorkspace
            creatorProfileId={release.profileId}
            initialDocuments={[document]}
            initialDocumentId={document.id}
          />
          <DocumentPanel />
        </div>
      </RightPanelProvider>
    </QueryClientProvider>
  );
}

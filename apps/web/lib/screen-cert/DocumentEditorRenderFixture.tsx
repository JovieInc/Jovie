'use client';

import '@/styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { CreatorDocumentsWorkspace } from '@/app/app/(shell)/library/CreatorDocumentsWorkspace';
import {
  documentRevisionsQueryKey,
  type RevisionSummary,
} from '@/app/app/(shell)/library/DocumentVersionStrip';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import { plainTextToRichTextDocument } from '@/lib/rich-text/document';

const FIXTURE_PROFILE_ID = '00000000-0000-4000-8000-0000000000d0';

/** The script the editor opens on: three revisions, two scenes. */
export const DOCUMENT_EDITOR_FIXTURE_TITLE = 'Deep End launch film';
export const DOCUMENT_EDITOR_FIXTURE_REVISION = 3;
const SCRIPT_TEXT = [
  'INT. STUDIO - NIGHT',
  'The room is dark except for the monitor. A kick drum loops under the first line.',
  'EXT. ROOFTOP - DAWN',
  'The city wakes up as the drop lands. Cut to the release card and the presave link.',
].join('\n\n');

const SELECTED_DOCUMENT: CreatorDocumentListItem = {
  id: '00000000-0000-4000-8000-0000000000d1',
  title: DOCUMENT_EDITOR_FIXTURE_TITLE,
  kind: 'script',
  stage: 'private_draft',
  currentRevision: DOCUMENT_EDITOR_FIXTURE_REVISION,
  content: plainTextToRichTextDocument(SCRIPT_TEXT),
  // The scene count reads line starts, the way the saved plain text stores it.
  plainText: SCRIPT_TEXT.replaceAll('\n\n', '\n'),
  updatedAt: '2026-11-30T18:00:00.000Z',
};

const FIXTURE_DOCUMENTS: readonly CreatorDocumentListItem[] = [
  SELECTED_DOCUMENT,
  {
    id: '00000000-0000-4000-8000-0000000000d2',
    title: 'Why the second verse changes key',
    kind: 'research',
    stage: 'private_draft',
    currentRevision: 1,
    content: plainTextToRichTextDocument('Notes from the session.'),
    plainText: 'Notes from the session.',
    updatedAt: '2026-11-28T18:00:00.000Z',
  },
  {
    id: '00000000-0000-4000-8000-0000000000d3',
    title: 'Tour diary as a weekly letter',
    kind: 'idea',
    stage: 'private_draft',
    currentRevision: 2,
    content: plainTextToRichTextDocument('One city per week.'),
    plainText: 'One city per week.',
    updatedAt: '2026-11-25T18:00:00.000Z',
  },
];

const HOUR_MS = 3_600_000;

/**
 * The revision history the revisions route returns for the selected script.
 * Ages are relative to load time so the strip's relative labels are the same
 * on every run ("2d ago", "5h ago", "20m ago").
 */
function fixtureRevisions(now: number): RevisionSummary[] {
  return [
    { revision: 1, hoursAgo: 48 },
    { revision: 2, hoursAgo: 5 },
    { revision: 3, hoursAgo: 1 / 3 },
  ].map(({ revision, hoursAgo }) => ({
    revision,
    title: DOCUMENT_EDITOR_FIXTURE_TITLE,
    createdAt: new Date(now - hoursAgo * HOUR_MS).toISOString(),
  }));
}

/** A client whose cache already holds the script's revision history. */
function createFixtureQueryClient(): QueryClient {
  const client = new QueryClient();
  const key = documentRevisionsQueryKey(
    SELECTED_DOCUMENT.id,
    SELECTED_DOCUMENT.currentRevision
  );
  client.setQueryDefaults(key, { staleTime: Number.POSITIVE_INFINITY });
  client.setQueryData(key, fixtureRevisions(Date.now()));
  return client;
}

/** Where the app shell paints the registered document editor. */
function DocumentEditorSlot() {
  const panel = useRightPanel();
  return (
    <aside
      aria-label='Document editor'
      data-testid='document-editor-render-panel'
      className='min-w-0 lg:w-[420px] lg:shrink-0'
    >
      {panel}
    </aside>
  );
}

/**
 * The real private documents workspace (`CreatorDocumentsWorkspace`) with a
 * script open in its editor: header, version strip, meta line and rich text
 * body. Presentation only: the list and revisions are fixture data, and no
 * request or write runs until someone saves.
 */
export function DocumentEditorRenderFixture() {
  const [queryClient] = useState(createFixtureQueryClient);
  return (
    <div
      data-testid='document-editor-render-fixture'
      className='flex min-h-screen flex-col bg-base text-primary-token lg:flex-row'
    >
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RightPanelProvider>
            <div className='flex min-w-0 flex-1 flex-col'>
              <CreatorDocumentsWorkspace
                creatorProfileId={FIXTURE_PROFILE_ID}
                initialDocuments={FIXTURE_DOCUMENTS}
                initialDocumentId={SELECTED_DOCUMENT.id}
              />
            </div>
            <DocumentEditorSlot />
          </RightPanelProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </div>
  );
}

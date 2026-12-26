import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useLayoutEffect, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { CreatorDocumentsWorkspace } from '@/app/app/(shell)/library/CreatorDocumentsWorkspace';
import { document } from '@/app/app/(shell)/library/creator-document-test-fixture';
import { ReleaseDocumentsPanel } from '@/app/app/(shell)/library/ReleaseDocumentsPanel';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';

function RegisteredEditor() {
  return useRightPanel();
}

const older = {
  ...document,
  id: '20000000-0000-4000-8000-000000000001',
  title: 'Earlier private caption',
};
const recent = Array.from({ length: 50 }, (_, index) => ({
  ...document,
  id: `recent-${index}`,
  title: `Recent draft ${index + 1}`,
}));

const meta = {
  title: 'App/Library/Release Document Attachment',
  component: CreatorDocumentsWorkspace,
  parameters: { layout: 'fullscreen' },
  args: {
    creatorProfileId: 'example-owner',
    initialDocuments: [...recent, older],
    initialDocumentId: older.id,
    initialNextCursor: 'example-next-page',
  },
  render: args => (
    <RightPanelProvider>
      <div className='flex h-screen'>
        <CreatorDocumentsWorkspace {...args} />
        <RegisteredEditor />
      </div>
    </RightPanelProvider>
  ),
} satisfies Meta<typeof CreatorDocumentsWorkspace>;

export default meta;
export const OlderDraft: StoryObj<typeof meta> = {};

const release = {
  id: '30000000-0000-4000-8000-000000000001',
  title: 'After Hours',
};

const attachedDraft = { ...older, releaseId: release.id };

function ReleaseDocumentsFixture({
  children,
}: Readonly<{ children: ReactNode }>) {
  const [client] = useState(() => new QueryClient());
  useLayoutEffect(() => {
    const browser = window as Window & {
      __jovieApiMock?: (request: { url: URL }) => Response | undefined;
    };
    const previous = browser.__jovieApiMock;
    browser.__jovieApiMock = request => {
      if (request.url.pathname !== '/api/library/documents/releases') {
        return previous?.(request);
      }
      if (request.url.searchParams.has('releaseId')) {
        return Response.json({ documents: [attachedDraft] });
      }
      return Response.json({ releases: [release] });
    };
    return () => {
      browser.__jovieApiMock = previous;
    };
  }, []);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export const AttachedDraft: StoryObj<typeof meta> = {
  args: { initialDocuments: [attachedDraft], initialNextCursor: null },
  decorators: [
    Story => (
      <ReleaseDocumentsFixture>
        <Story />
      </ReleaseDocumentsFixture>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Change Release' })
    );
    const trigger = await canvas.findByRole('button', {
      name: `Release, ${release.title}`,
    });
    await expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await expect(
      await canvas.findByRole('menuitemradio', { name: release.title })
    ).toHaveAttribute('aria-checked', 'true');
  },
};

export const ReleaseInspector: StoryObj<typeof meta> = {
  render: () => (
    <ReleaseDocumentsFixture>
      <aside
        aria-label='Release documents'
        className='ml-auto flex min-h-screen w-full flex-col gap-4 bg-surface-1 p-4 text-primary-token'
        style={{ maxWidth: 400 }}
      >
        <h1 className='text-lg font-medium'>{release.title}</h1>
        <ReleaseDocumentsPanel
          profileId='example-owner'
          releaseId={release.id}
        />
      </aside>
    </ReleaseDocumentsFixture>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('link', { name: attachedDraft.title })
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'New Document' }));
    await expect(canvas.getByRole('textbox', { name: 'Title' })).toHaveFocus();
  },
};

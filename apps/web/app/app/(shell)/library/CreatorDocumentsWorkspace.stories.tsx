import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fireEvent, within } from 'storybook/test';
import { CreatorDocumentsWorkspace } from './CreatorDocumentsWorkspace';
import { document } from './creator-document-test-fixture';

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
  title: 'App/Library/Private document reopen',
  component: CreatorDocumentsWorkspace,
  parameters: { layout: 'fullscreen' },
  args: {
    creatorProfileId: 'example-owner',
    initialDocuments: [...recent, older],
    initialDocumentId: older.id,
    initialNextCursor: 'example-next-page',
  },
  render: args => (
    <div className='flex h-screen'>
      <CreatorDocumentsWorkspace {...args} />
    </div>
  ),
} satisfies Meta<typeof CreatorDocumentsWorkspace>;

export default meta;
export const OlderDraft: StoryObj<typeof meta> = {};

export const LongTitle: StoryObj<typeof meta> = {
  args: {
    initialDocuments: [
      {
        ...older,
        title:
          'Notes from North Pier: the last ferry, the first take and the field recordings we kept for the final verse of the live session',
      },
    ],
    initialNextCursor: null,
  },
};

export const Empty: StoryObj<typeof meta> = {
  args: {
    initialDocuments: [],
    initialDocumentId: null,
    initialNextCursor: null,
  },
};

export const LoadFailed: StoryObj<typeof meta> = {
  args: { ...Empty.args, initialLoadFailed: true },
};

export const VoiceAndBrand: StoryObj<typeof meta> = {
  args: {
    initialDocuments: [
      { ...document, title: 'Recent draft 1' },
      {
        ...older,
        title: 'Voice and brand',
        isVoiceAndBrand: true,
      },
    ],
    initialDocumentId: null,
    initialNextCursor: null,
  },
};

export const OwnerDocumentMenu: StoryObj<typeof meta> = {
  args: {
    initialDocuments: [
      { ...document, title: 'Paper Satellites', canDelete: true, kind: 'idea' },
      {
        ...older,
        title: 'Voice and brand',
        canDelete: true,
        isVoiceAndBrand: true,
      },
    ],
    initialDocumentId: null,
    initialNextCursor: null,
  },
  play: async ({ canvasElement }) => {
    const row = await within(canvasElement).findByRole('button', {
      name: /Paper Satellites/,
    });
    const { x, y } = row.getBoundingClientRect();
    fireEvent.contextMenu(row, { clientX: x + 20, clientY: y + 16 });
    const menu = within(canvasElement.ownerDocument.body);
    await expect(
      await menu.findByRole('menuitem', { name: 'Delete…' })
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Develop With Jovie' })
    ).toBeVisible();
  },
};

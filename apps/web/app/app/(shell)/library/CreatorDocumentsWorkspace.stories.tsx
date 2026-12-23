import type { Meta, StoryObj } from '@storybook/nextjs-vite';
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

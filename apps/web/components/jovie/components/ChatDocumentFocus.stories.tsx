import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HttpResponse, http } from 'msw';
import { within } from 'storybook/test';
import { plainTextToRichTextDocument } from '@/lib/rich-text/document';
import { ChatDocumentFocus } from './ChatDocumentFocus';

const meta = {
  title: 'Product/Chat/Document Focus',
  component: ChatDocumentFocus,
  parameters: {
    layout: 'fullscreen',
    msw: {
      handlers: [
        http.get('/api/library/documents', () =>
          HttpResponse.json({
            documents: [
              {
                id: 'release-announcement',
                title: 'Release announcement',
                kind: 'idea',
                currentRevision: 1,
                content: plainTextToRichTextDocument(
                  'My new single is out this Friday.'
                ),
              },
            ],
            nextCursor: null,
          })
        ),
      ],
    },
  },
  args: { open: true, onExit: () => {}, onAsk: () => {} },
  decorators: [
    Story => (
      <div className='relative h-dvh'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ChatDocumentFocus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LibraryDocuments: Story = {};

export const Empty: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get('/api/library/documents', () =>
          HttpResponse.json({ documents: [], nextCursor: null })
        ),
      ],
    },
  },
};

export const ErrorLoading: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get('/api/library/documents', () =>
          HttpResponse.json({}, { status: 500 })
        ),
      ],
    },
  },
};

export const PermissionDenied: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get('/api/library/documents', () =>
          HttpResponse.json({}, { status: 403 })
        ),
      ],
    },
  },
};

export const Offline: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get('/api/library/documents', () => HttpResponse.error()),
      ],
    },
  },
};

export const LongContent: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: /release announcement and campaign plan/i,
      })
    );
  },
  parameters: {
    msw: {
      handlers: [
        http.get('/api/library/documents', () =>
          HttpResponse.json({
            documents: [
              {
                id: 'release-plan',
                title:
                  'Release announcement and campaign plan for the upcoming independent single',
                kind: 'idea',
                currentRevision: 1,
                content: plainTextToRichTextDocument(
                  Array.from(
                    { length: 20 },
                    (_, week) =>
                      `Week ${week + 1}: Share a studio clip and update the press kit.`
                  ).join('\n\n')
                ),
              },
            ],
            nextCursor: null,
          })
        ),
      ],
    },
  },
};

export const RtlOverflow: Story = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl' className='mx-auto w-full max-w-sm'>
        <Story />
      </div>
    ),
  ],
};

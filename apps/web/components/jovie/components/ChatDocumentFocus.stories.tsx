import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { within } from 'storybook/test';
import { plainTextToRichTextDocument } from '@/lib/rich-text/document';
import { ChatDocumentFocus } from './ChatDocumentFocus';

type ApiMock = (request: {
  url: URL;
  init?: RequestInit;
}) => Response | Promise<Response> | undefined;

function mockDocuments(respond: (url: URL) => Response | Promise<Response>) {
  return () => {
    const mockWindow = window as Window & { __jovieApiMock?: ApiMock };
    const previous = mockWindow.__jovieApiMock;
    mockWindow.__jovieApiMock = request =>
      request.url.pathname === '/api/library/documents'
        ? respond(request.url)
        : previous?.(request);
    return () => {
      mockWindow.__jovieApiMock = previous;
    };
  };
}

function documentResponse(
  title: string,
  text: string,
  nextCursor: string | null = null
) {
  return Response.json({
    documents: [
      {
        id: 'release-announcement',
        title,
        kind: 'idea',
        currentRevision: 1,
        content: plainTextToRichTextDocument(text),
      },
    ],
    nextCursor,
  });
}

const meta = {
  title: 'Product/Chat/Document Focus',
  component: ChatDocumentFocus,
  parameters: { layout: 'fullscreen' },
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

export const LibraryDocuments: Story = {
  beforeEach: mockDocuments(() =>
    documentResponse(
      'Release announcement',
      'My new single is out this Friday.'
    )
  ),
};

export const Loading: Story = {
  beforeEach: mockDocuments(() => new Promise<Response>(() => undefined)),
};

export const PartialPagination: Story = {
  beforeEach: mockDocuments(url =>
    url.searchParams.has('cursor')
      ? new Promise<Response>(() => undefined)
      : documentResponse(
          'Release announcement',
          'My new single is out this Friday.',
          'page-2'
        )
  ),
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Load More' })
    );
    await canvas.findByText('Loading documents…');
  },
};

export const Empty: Story = {
  beforeEach: mockDocuments(() =>
    Response.json({ documents: [], nextCursor: null })
  ),
};

export const ErrorLoading: Story = {
  beforeEach: mockDocuments(() => Response.json({}, { status: 500 })),
};

export const PermissionDenied: Story = {
  beforeEach: mockDocuments(() => Response.json({}, { status: 403 })),
};

export const Offline: Story = {
  beforeEach: mockDocuments(() =>
    Promise.reject(new TypeError('Failed to fetch'))
  ),
};

export const LongContent: Story = {
  beforeEach: mockDocuments(() =>
    documentResponse(
      'Release announcement and campaign plan for the upcoming independent single',
      Array.from(
        { length: 20 },
        (_, week) =>
          `Week ${week + 1}: Share a studio clip and update the press kit.`
      ).join('\n\n')
    )
  ),
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: /release announcement and campaign plan/i,
      })
    );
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

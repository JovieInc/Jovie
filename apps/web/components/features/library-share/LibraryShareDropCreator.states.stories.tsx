import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LibraryShareDropCreator } from './LibraryShareDropCreator';

type ApiMock = (request: {
  url: URL;
  init?: RequestInit;
}) => Response | Promise<Response> | undefined;

const DROPS_PATH = '/api/library/share-drops';

function mockDrops(respond: () => Response | Promise<Response>) {
  const target = globalThis as typeof globalThis & {
    __jovieApiMock?: ApiMock;
  };
  const previous = target.__jovieApiMock;
  target.__jovieApiMock = request =>
    request.url.pathname === DROPS_PATH ? respond() : previous?.(request);
  return () => {
    target.__jovieApiMock = previous;
  };
}

const meta = {
  title: 'Library/LibraryShareDropCreator/States',
  component: LibraryShareDropCreator,
  parameters: { layout: 'centered' },
  args: {
    releaseIds: ['release-story-1', 'release-story-2'],
    defaultTitle: 'Story drop',
    open: true,
    onOpenChange: () => undefined,
  },
} satisfies Meta<typeof LibraryShareDropCreator>;

export default meta;
type Story = StoryObj<typeof meta>;

const createButton = (canvasElement: HTMLElement) =>
  within(canvasElement).getByTestId('library-share-create-submit');

/** Loading: the create request is still in flight. */
export const LoadingCreate: Story = {
  beforeEach: () => mockDrops(() => new Promise<Response>(() => {})),
  play: async ({ canvasElement }) => {
    await userEvent.click(createButton(canvasElement));
    await expect(
      within(canvasElement).getByRole('button', { name: 'Creating…' })
    ).toBeDisabled();
  },
};

/** Empty: there are no assets to curate into a drop. */
export const EmptyNoAssets: Story = {
  args: { releaseIds: [], candidateAssets: [], defaultTitle: 'Story drop' },
  play: async ({ canvasElement }) => {
    await expect(createButton(canvasElement)).toBeDisabled();
  },
};

/** Error: the create route answered with a server error. */
export const ErrorCreateFailed: Story = {
  beforeEach: () =>
    mockDrops(async () =>
      Response.json({ error: 'Failed to create share drop' }, { status: 500 })
    ),
  play: async ({ canvasElement }) => {
    await userEvent.click(createButton(canvasElement));
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Create link' })
    ).toBeEnabled();
  },
};

/** Partial: a single asset, every optional control left at its default. */
export const PartialSingleAsset: Story = {
  args: { releaseIds: ['release-story-1'], defaultTitle: 'Story drop' },
};

/** Long content: a long drop title and long curated asset names. */
export const LongContentTitles: Story = {
  args: {
    releaseIds: ['release-long-1'],
    candidateAssets: [
      {
        id: 'release-long-1',
        title:
          'The Extraordinarily Long Titled Deluxe Anniversary Edition of Summer Lights',
      },
      {
        id: 'release-long-2',
        title: 'Another asset with a name long enough to truncate on one line',
      },
    ],
    defaultTitle: 'Press kit for the anniversary reissue and every bonus track',
  },
};

/** Offline: the create request never reaches the network. */
export const OfflineCreate: Story = {
  beforeEach: () =>
    mockDrops(() => Promise.reject(new TypeError('Failed to fetch'))),
  play: async ({ canvasElement }) => {
    await userEvent.click(createButton(canvasElement));
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Create link' })
    ).toBeEnabled();
  },
};

/** Rtl: the create panel mirrors under a right-to-left document. */
export const RtlPanel: Story = {
  args: { defaultTitle: 'إصدار خاص' },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LibraryShareDropCreator } from './LibraryShareDropCreator';

const meta = {
  title: 'Library/LibraryShareDropCreator',
  component: LibraryShareDropCreator,
  beforeEach: () => {
    const target = globalThis as typeof globalThis & {
      __jovieApiMock?: (request: {
        url: URL;
        init?: RequestInit;
      }) => Response | Promise<Response> | undefined;
    };
    const previous = target.__jovieApiMock;
    target.__jovieApiMock = request =>
      request.url.pathname === '/api/library/share-drops'
        ? Response.json({ shareUrl: 'https://jov.ie/launch/story-share' })
        : previous?.(request);
    return () => {
      target.__jovieApiMock = previous;
    };
  },
  parameters: {
    layout: 'centered',
    jovie: {
      uncoveredProps: ['onCreated', 'disabled'],
    },
  },
} satisfies Meta<typeof LibraryShareDropCreator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    releaseIds: ['release-story-1', 'release-story-2'],
    defaultTitle: 'Story launch',
  },
};

export const CuratedAssets: Story = {
  args: {
    releaseIds: ['release-story-1'],
    candidateAssets: [
      { id: 'release-story-1', title: 'Story single' },
      { id: 'release-story-2', title: 'Story live session' },
    ],
    defaultTitle: 'Story press kit',
  },
};

export const OpenFromLinkRow: Story = {
  args: {
    releaseIds: ['release-story-1'],
    defaultTitle: 'Story files',
    open: true,
    onOpenChange: () => undefined,
  },
};

export const LinkReady: Story = {
  args: {
    releaseIds: ['release-story-1'],
    defaultTitle: 'Story files',
    open: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('library-share-create-submit'));
    const result = await canvas.findByTestId('library-share-created-panel');
    await expect(result).toHaveTextContent('Share Link Ready');
    await expect(result).toHaveTextContent(
      'Anyone with this link can view these files.'
    );
  },
};

export const PassphraseLinkReady: Story = {
  args: {
    releaseIds: ['release-story-1'],
    defaultTitle: 'Story files',
    open: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('library-share-passphrase-input'),
      'story-passphrase'
    );
    await userEvent.click(canvas.getByTestId('library-share-create-submit'));
    await expect(
      await canvas.findByTestId('library-share-created-panel')
    ).toHaveTextContent(
      'Anyone with this link and the passphrase can view these files.'
    );
  },
};

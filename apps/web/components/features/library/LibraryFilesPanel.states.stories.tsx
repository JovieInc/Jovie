import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fireEvent, within } from 'storybook/test';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { LibraryFilesPanel } from './LibraryFilesPanel';

const asset = (overrides: Partial<LibraryReleaseAsset> = {}) =>
  ({
    id: 'release-1',
    title: 'Take Me Over',
    artworkUrl: 'https://cdn.example.com/artwork.jpg',
    hasArtwork: true,
    ...overrides,
  }) as LibraryReleaseAsset;

const meta = {
  title: 'Library/LibraryFilesPanel/States',
  component: LibraryFilesPanel,
  parameters: { layout: 'padded' },
  args: {
    asset: asset({ previewUrl: 'https://cdn.example.com/master.mp3' }),
    downloads: [],
  },
  decorators: [
    function FilesPanelFrameDecorator(Story) {
      return (
        <div className='w-full max-w-md bg-page p-4 text-primary-token'>
          <Story />
        </div>
      );
    },
  ],
} satisfies Meta<typeof LibraryFilesPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the release has no attached media yet. */
export const EmptyNoFiles: Story = {
  args: { asset: asset({ previewUrl: null, artworkUrl: null }) },
};

/** Error: an attached file fails to upload and the panel reports it. */
export const ErrorAttachFailed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.drop(canvas.getByTestId('library-files-panel'), {
      dataTransfer: {
        files: [new File(['art'], 'cover.png', { type: 'image/png' })],
        types: ['Files'],
      },
    });
    await expect(
      await canvas.findByText(/could not|failed|try again/i)
    ).toBeVisible();
  },
};

/** Partial: only the published artwork is attached, no audio preview. */
export const PartialArtworkOnly: Story = {
  args: { asset: asset({ previewUrl: null }) },
};

/** Long content: a long file name truncates inside the row. */
export const LongContentFileName: Story = {
  args: {
    downloads: [
      {
        id: 'download-long',
        releaseId: 'release-1',
        title: 'Stem pack',
        fileName:
          'take-me-over-final-mastered-mix-3-2026-remaster-from-the-original-session-tapes.zip',
      },
    ],
  },
};

/** Offline: the attach upload never reaches the network. */
export const OfflineAttach: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    fireEvent.drop(canvas.getByTestId('library-files-panel'), {
      dataTransfer: {
        files: [new File(['art'], 'cover.png', { type: 'image/png' })],
        types: ['Files'],
      },
    });
    await expect(
      await canvas.findByText(/could not|failed|try again/i)
    ).toBeVisible();
  },
};

/** Permission denied: the panel is read-only for this viewer. */
export const PermissionDeniedReadOnly: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('library-attach-file')
    ).toBeDisabled();
  },
};

/** Rtl: the file list mirrors under a right-to-left document. */
export const RtlFiles: Story = {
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

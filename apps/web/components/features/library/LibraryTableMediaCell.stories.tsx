import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn } from 'storybook/test';
import { buildLibraryReleaseAssets } from '@/app/app/(shell)/library/library-data';
import {
  LibraryPreviewContext,
  LibraryTableMediaCell,
} from './LibraryTableMediaCell';

const [asset] = buildLibraryReleaseAssets([
  {
    profileId: 'profile-1',
    id: 'release-1',
    title: 'Take Me Over',
    artistNames: ['Tim White'],
    status: 'released',
    artworkUrl: null,
    slug: 'take-me-over',
    smartLinkPath: '/tim/take-me-over',
    providers: [],
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    previewUrl: 'https://example.invalid/audio-preview.mp3',
    previewVerification: 'verified',
  },
]);

const onTogglePreview = fn();
const meta = {
  title: 'Library/LibraryTableMediaCell',
  component: LibraryTableMediaCell,
  parameters: { layout: 'centered' },
  args: { asset: asset!, className: 'h-10 w-10' },
} satisfies Meta<typeof LibraryTableMediaCell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Play: Story = {
  render: args => (
    <LibraryPreviewContext.Provider
      value={{ playingPreviewId: null, onTogglePreview }}
    >
      <LibraryTableMediaCell {...args} />
    </LibraryPreviewContext.Provider>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Play Preview for Take Me Over' })
    );
    await expect(onTogglePreview).toHaveBeenCalled();
  },
};

export const Pause: Story = {
  render: args => (
    <LibraryPreviewContext.Provider
      value={{ playingPreviewId: args.asset.id, onTogglePreview }}
    >
      <LibraryTableMediaCell {...args} />
    </LibraryPreviewContext.Provider>
  ),
};

export const PreviewUnavailable: Story = {
  ...Play,
  play: async ({ canvas }) => {
    await expect(canvas.getByText('No audio preview')).toBeInTheDocument();
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
  },
  args: {
    asset: { ...asset!, previewUrl: null, previewVerification: 'missing' },
  },
};

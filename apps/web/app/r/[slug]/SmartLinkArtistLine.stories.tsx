import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SmartLinkArtistLine } from './SmartLinkArtistLine';

const artist = { name: 'Ari Vale', handle: 'ari-vale' };
const meta = {
  title: 'Public/Release/SmartLinkArtistLine',
  component: SmartLinkArtistLine,
  args: { artist },
  decorators: [
    Story => (
      <div className='mx-auto max-w-sm text-center'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SmartLinkArtistLine>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Empty: Story = {
  args: { primaryArtists: [], featuredArtists: [] },
};
export const Partial: Story = { args: { artist: { ...artist, handle: null } } };
export const LongContent: Story = {
  args: {
    primaryArtists: [
      artist,
      { name: 'Lio Fern and the Seaside Ensemble', handle: null },
    ],
    featuredArtists: [{ name: 'Mira Lane', handle: 'mira-lane' }],
  },
};
export const RtlOverflow: Story = {
  args: LongContent.args,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

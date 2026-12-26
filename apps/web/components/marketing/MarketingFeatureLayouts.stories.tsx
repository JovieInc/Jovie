import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { RealCapture } from '@/components/homepage/v3/RealCapture';
import {
  MarketingArtistClose,
  MarketingFeatureWide,
  MarketingPhoneFrame,
} from './MarketingFeatureLayouts';

const meta = {
  title: 'Marketing/Artist story',
  component: MarketingArtistClose,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof MarketingArtistClose>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ArtistSearch: Story = {};
export const PublicProfile: Story = {
  render: () => (
    <MarketingFeatureWide
      owner='story'
      headingId='profile'
      title='Make your work easy to find.'
      support='Your music, shows and links on one page, made from your Spotify.'
    >
      <div className='mx-auto max-w-sm'>
        <MarketingPhoneFrame>
          <RealCapture capture='profile' />
        </MarketingPhoneFrame>
      </div>
    </MarketingFeatureWide>
  ),
};

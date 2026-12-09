import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistProfileClaimPreview } from './ArtistProfileClaimPreview';

const meta = {
  title: 'Marketing/Artist Profile/Claim Preview',
  component: ArtistProfileClaimPreview,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-72 max-w-full'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ArtistProfileClaimPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Claim: Story = {};

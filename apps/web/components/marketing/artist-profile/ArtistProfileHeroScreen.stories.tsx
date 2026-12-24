import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistProfileHeroScreen } from './ArtistProfileHeroScreen';

const meta = {
  title: 'Marketing/Artist Profile/ArtistProfileHeroScreen',
  component: ArtistProfileHeroScreen,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='h-dvh w-96'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ArtistProfileHeroScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

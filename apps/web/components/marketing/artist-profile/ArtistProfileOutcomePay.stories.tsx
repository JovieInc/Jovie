import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistProfileOutcomePay } from './ArtistProfileOutcomePay';
import { ArtistProfilePhoneFrame } from './ArtistProfilePhoneFrame';

const meta = {
  title: 'Marketing/Artist Profile/ArtistProfileOutcomePay',
  component: ArtistProfileOutcomePay,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='w-72'>
        <ArtistProfilePhoneFrame size='fluid' cropBelowDesktop>
          <Story />
        </ArtistProfilePhoneFrame>
      </div>
    ),
  ],
} satisfies Meta<typeof ArtistProfileOutcomePay>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

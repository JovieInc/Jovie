import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistStoryClaim } from './ArtistStoryClaim';
import './ArtistStory.css';

const meta = {
  title: 'Marketing/Artist story claim',
  component: ArtistStoryClaim,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ArtistStoryClaim>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const KeyboardFocus: Story = {
  play: async ({ userEvent }) => {
    await userEvent.tab();
  },
};
export const Narrow: Story = {
  render: () => (
    <div className='feature-story story-search' style={{ width: 320 }}>
      <ArtistStoryClaim />
    </div>
  ),
};

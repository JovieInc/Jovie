import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ThreadAudioCard } from './ThreadAudioCard';

/** State coverage for the in-thread audio card. Playable lives in ThreadAudioCard.stories.tsx. */
const meta = {
  title: 'Shell/ThreadAudioCard States',
  component: ThreadAudioCard,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-96 bg-(--app-shell-content-surface) p-3'>
        <Story />
      </div>
    ),
  ],
  args: {
    title: 'Lost in the Light',
    artist: 'Bahamas',
    duration: '3:33',
    onPlay: fn(),
  },
} satisfies Meta<typeof ThreadAudioCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** LongContent: a title and credit longer than the card's one-line slots. */
export const LongContentCredits: Story = {
  args: {
    title:
      'Midnight Drive Through the Neon City (Extended Club Mix featuring the Late Night Strings)',
    artist: 'The Long Weekend Collective and the Northern Lights Choir',
    duration: '12:48',
  },
};

/** RtlOverflow: the card inside a right-to-left thread. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div dir='rtl' lang='ar'>
      <ThreadAudioCard {...args} />
    </div>
  ),
};

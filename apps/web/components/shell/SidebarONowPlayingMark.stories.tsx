import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SidebarONowPlayingMark } from './SidebarONowPlayingMark';

// A self-contained cover so the story decodes without a network.
const COVER =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const meta = {
  title: 'Shell/SidebarONowPlayingMark',
  component: SidebarONowPlayingMark,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-56 bg-sidebar p-2 text-primary-token'>
        <Story />
      </div>
    ),
  ],
  args: {
    pose: 'pause',
    artworkUrl: COVER,
    userStartSeq: 0,
    sidebarActive: true,
    handledSeqRef: { current: 0 },
  },
} satisfies Meta<typeof SidebarONowPlayingMark>;

export default meta;
type Story = StoryObj<typeof meta>;

/** At rest while playing: the pause pose, no art. */
export const Playing: Story = {};

/** Paused at rest: the play pose. */
export const Paused: Story = { args: { pose: 'triangle' } };

/** A user start: the O turns to the art frame, holds, then turns back. */
export const UserStarted: Story = { args: { userStartSeq: 1 } };

/** No cover art (or a decode failure) never flips. */
export const NoArt: Story = { args: { artworkUrl: null, userStartSeq: 1 } };

/** The mark is 20px whatever surrounds it: a long title beside it cannot grow it. */
export const LongContent: Story = {
  render: args => (
    <div className='flex items-center gap-2'>
      <SidebarONowPlayingMark {...args} />
      <span className='truncate text-2xs text-sidebar-muted'>
        Midnight Drive Through the Neon City (Extended Club Mix)
      </span>
    </div>
  ),
};

/** Right-to-left rows mirror the layout; the mark does not move or flip sides. */
export const RtlOverflow: Story = {
  render: args => (
    <div dir='rtl' className='flex items-center gap-2'>
      <SidebarONowPlayingMark {...args} />
      <span className='truncate text-2xs text-sidebar-muted'>
        أغنية بعنوان طويل جدا لاختبار تجاوز النص في الصف
      </span>
    </div>
  ),
};

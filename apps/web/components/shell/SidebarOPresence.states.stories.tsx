import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { SidebarOPresence } from './SidebarOPresence';

/** State coverage for the docked O; Idle and Playing live in SidebarOPresence.stories.tsx. */
const meta = {
  title: 'Shell/SidebarOPresence States',
  component: SidebarOPresence,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='group w-56 bg-sidebar text-primary-token'>
        <Story />
        <div id='o-composer-state' />
      </div>
    ),
  ],
} satisfies Meta<typeof SidebarOPresence>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the desktop updater is checking, so the status slot reveals. */
export const LoadingUpdateCheck: Story = {
  args: { updating: true },
};

/** Empty: nothing loaded — no player, no composer, no update. */
export const EmptyAtRest: Story = {};

/** Partial: a loaded track with a title but no artist credit. */
export const PartialPlayerNoArtist: Story = {
  args: {
    player: {
      title: 'Never Say A Word',
      artist: null,
      isPlaying: false,
      onToggle: fn(),
      onExpand: fn(),
    },
  },
};

/** RtlOverflow: the docked O inside a right-to-left sidebar. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div
      dir='rtl'
      lang='ar'
      className='group w-56 bg-sidebar text-primary-token'
    >
      <SidebarOPresence {...args} />
      <div id='o-composer-state' />
    </div>
  ),
};

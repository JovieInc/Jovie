import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { DrawerHero } from './DrawerHero';

/**
 * State coverage for the drawer hero: the title is the only required part, so
 * Empty and Partial exercise the slot layouts without artwork, meta or
 * trailing content. Default and StableRail live in DrawerHero.stories.tsx.
 */
const meta = {
  title: 'Shell/DrawerHero States',
  component: DrawerHero,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-96 bg-(--app-shell-content-surface)'>
        <Story />
      </div>
    ),
  ],
  args: {
    title: 'Lost in the Light',
  },
} satisfies Meta<typeof DrawerHero>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: only the required title; no artwork, meta or trailing slot. */
export const EmptyTitleOnly: Story = {
  args: {
    title: 'Untitled release',
  },
};

/** Partial: title and subtitle, with no status, meta or trailing content. */
export const PartialTitleAndSubtitle: Story = {
  args: {
    title: 'Lost in the Light',
    subtitle: 'Bahamas · Earthtones',
    onPlay: fn(),
  },
};

/** LongContent: a release and artist name longer than the reserved rail slot. */
export const LongContentClamped: Story = {
  args: {
    density: 'rail',
    stableLayout: true,
    title:
      'Midnight Drive Through the Neon City (Extended Club Mix featuring the Late Night Strings)',
    subtitle:
      'The Long Weekend Collective · The Complete Singles Collection 2019–2026',
    meta: <span>Single</span>,
    trailing: <span>jov.ie/long-weekend-collective/midnight-drive</span>,
    onPlay: fn(),
    onMenu: fn(),
  },
};

/** RtlOverflow: the same hero inside a right-to-left shell. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div dir='rtl' lang='ar'>
      <DrawerHero {...args} />
    </div>
  ),
  args: {
    title: 'Lost in the Light',
    subtitle: 'Bahamas · Earthtones',
    playLabel: 'Play LI — Lost in the Light',
    artwork: (
      <div className='grid h-16 w-16 place-items-center rounded-lg bg-surface-2 text-caption text-tertiary-token'>
        LI
      </div>
    ),
    meta: <span>Single</span>,
    onPlay: fn(),
    onMenu: fn(),
  },
};

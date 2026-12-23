import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { BottomTabBar } from './BottomTabBar';

/**
 * Rendered states of the profile tab strip. The default stories live in
 * BottomTabBar.stories.tsx.
 */
const StripFrame: Decorator = function StripFrame(Story) {
  return (
    <div className='flex min-h-svh items-start justify-center bg-surface-0 px-4 pt-6'>
      <div className='w-full max-w-sm'>
        <Story />
      </div>
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Profile/Navigation/BottomTabBar/States',
  component: BottomTabBar,
  parameters: { layout: 'fullscreen' },
  decorators: [StripFrame],
  args: {
    activeTab: 'profile',
    hasTourDates: false,
    isMenuOpen: false,
    onTabSelect: fn(),
  },
} satisfies Meta<typeof BottomTabBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Partial: the menu is open, so no destination is active and the lens hides.
 * Events stays visible even without events.
 */
export const PartialNoActiveDestination: Story = {
  args: { isMenuOpen: true },
};

const NarrowFrame: Decorator = function NarrowFrame(Story) {
  return (
    <div className='mx-auto w-70'>
      <Story />
    </div>
  );
};

/**
 * Long content: all four words, the 600-weight active label included, in a
 * 280px column, narrower than the 320px phone floor. Labels truncate inside
 * their 44px cells instead of wrapping or overlapping.
 */
export const LongContentNarrowColumn: Story = {
  args: { activeTab: 'tour', hasTourDates: true },
  decorators: [NarrowFrame],
};

/** Right-to-left: the strip in an Arabic document direction. */
export const RtlArabicDocument: Story = {
  args: { activeTab: 'listen' },
  decorators: [RtlFrame],
};

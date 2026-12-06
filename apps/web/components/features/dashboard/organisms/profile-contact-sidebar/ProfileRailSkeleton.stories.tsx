import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  ProfileBentoSkeleton,
  ProfileEditorSkeleton,
} from './ProfileRailSkeleton';

const meta = {
  title: 'Features/Dashboard/ProfileContactSidebar/ProfileRailSkeleton',
  component: ProfileBentoSkeleton,
  decorators: [
    Story => (
      <div className='flex h-180 w-90 flex-col bg-surface-1'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileBentoSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The read-only rail while preview data loads. */
export const Loading: Story = {};

/** The tabbed editor while preview data loads (deep-linked `tab`). */
export const LoadingEditor: Story = {
  render: () => <ProfileEditorSkeleton />,
};

export const RtlLoading: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='flex h-180 w-90 flex-col'>
        <Story />
      </div>
    ),
  ],
};

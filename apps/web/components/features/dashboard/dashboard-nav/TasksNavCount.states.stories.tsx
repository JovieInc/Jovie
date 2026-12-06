import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { TasksNavCount } from './TasksNavCount';

/** Rendered states of the open-task count badge. */
const meta = {
  title: 'Dashboard/Nav/TasksNavCount/States',
  component: TasksNavCount,
  args: { count: 4 },
} satisfies Meta<typeof TasksNavCount>;

export default meta;
type Story = StoryObj<typeof meta>;

function withRtl(StoryFn: () => ReactNode) {
  return <div dir='rtl'>{StoryFn()}</div>;
}

/** Loading: stats not loaded yet, so the badge renders nothing. */
export const LoadingNoCount: Story = { args: { count: 0 } };

/** Empty: zero open tasks renders nothing. */
export const EmptyZero: Story = { args: { count: 0 } };

/** Error: a failed stats query falls back to no badge. */
export const ErrorNoBadge: Story = { args: { count: 0 } };

/** Offline: cached count stays visible. */
export const OfflineCached: Story = { args: { count: 12 } };

/** Long content: a four-digit count stays on one line. */
export const LongContentCount: Story = { args: { count: 1284 } };

/** Rtl: the count mirrors in a right-to-left rail. */
export const RtlCount: Story = { args: { count: 4 }, decorators: [withRtl] };

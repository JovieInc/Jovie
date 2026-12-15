import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type React from 'react';
import { SharedViewPage } from './SharedViewPage';
import { ViewRenderer } from './ViewRenderer';
import { STATE_VIEW_SPEC } from './ViewRenderer.states.stories';

/**
 * Rendered states of the shared view page. The default stories live in
 * SharedViewPage.stories.tsx.
 */
const RtlFrame = (Story: () => React.JSX.Element) => (
  <div dir='rtl' lang='ar'>
    <Story />
  </div>
);

const meta = {
  title: 'Features/Views/SharedViewPage/States',
  component: SharedViewPage,
  parameters: { layout: 'fullscreen' },
  args: {
    token: 'a'.repeat(32),
    initialViewerState: 'anonymous',
    title: STATE_VIEW_SPEC.title,
    updatedAt: '2026-11-22T00:00:00.000Z',
    children: <ViewRenderer spec={STATE_VIEW_SPEC} />,
  },
} satisfies Meta<typeof SharedViewPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A shared view with no title and no rendered content. */
export const EmptyView: Story = {
  args: {
    title: undefined,
    updatedAt: undefined,
    children: null,
  },
};

/** A long title and long content wrap inside the page shell. */
export const LongContentTitle: Story = {
  args: {
    title:
      'Fan growth by city, source and release for the last thirty days, shared by your agent',
    children: <ViewRenderer spec={STATE_VIEW_SPEC} />,
  },
};

/** Right-to-left layout mirrors the page chrome and content. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};

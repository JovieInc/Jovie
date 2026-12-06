import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SharedViewPage } from './SharedViewPage';
import { ViewRenderer } from './ViewRenderer';
import { SAMPLE_VIEW_SPEC } from './ViewRenderer.stories';

const meta = {
  title: 'Features/Views/SharedViewPage',
  component: SharedViewPage,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
  args: {
    token: 'a'.repeat(32),
    initialViewerState: 'anonymous',
    title: SAMPLE_VIEW_SPEC.title,
    updatedAt: '2026-11-22T00:00:00.000Z',
    children: <ViewRenderer spec={SAMPLE_VIEW_SPEC} />,
  },
} satisfies Meta<typeof SharedViewPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignedOut: Story = {};

export const SignedIn: Story = { args: { initialViewerState: 'can-save' } };

export const OwnsView: Story = {
  args: { initialViewerState: 'owner' },
};

export const AlreadySaved: Story = { args: { initialViewerState: 'saved' } };

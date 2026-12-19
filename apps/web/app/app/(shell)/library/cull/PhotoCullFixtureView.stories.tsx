import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PhotoCullFixtureView } from './PhotoCullFixtureView';

const meta: Meta<typeof PhotoCullFixtureView> = {
  title: 'Library/Photo Culling/Fixture Preview',
  component: PhotoCullFixtureView,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof PhotoCullFixtureView>;

export const SyntheticFixture: Story = {
  render: () => <PhotoCullFixtureView />,
};

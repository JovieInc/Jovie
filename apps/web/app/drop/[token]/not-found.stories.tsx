import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import LibraryShareDropNotFound from './not-found';

const meta = {
  title: 'Public/Routes/LibraryShareDropNotFound',
  component: LibraryShareDropNotFound,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof LibraryShareDropNotFound>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

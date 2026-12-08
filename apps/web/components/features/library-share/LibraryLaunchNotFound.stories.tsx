import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import LibraryLaunchNotFound from '@/app/launch/[token]/not-found';

const meta = {
  title: 'Public/Routes/LibraryLaunchNotFound',
  component: LibraryLaunchNotFound,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof LibraryLaunchNotFound>;

export default meta;

export const MissingLink: StoryObj<typeof meta> = {};

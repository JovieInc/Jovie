import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { NewSongDrawer } from './NewSongDrawer';

const meta = {
  title: 'Work/NewSongDrawer',
  component: NewSongDrawer,
  parameters: { layout: 'fullscreen' },
  args: { onClose: () => undefined },
} satisfies Meta<typeof NewSongDrawer>;

export default meta;
export const Empty: StoryObj<typeof meta> = {};

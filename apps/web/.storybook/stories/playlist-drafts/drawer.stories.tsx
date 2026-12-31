import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DraftFrame } from './document.stories';

const meta = {
  title: 'Playlists/Submission Preview',
  component: DraftFrame,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof DraftFrame>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = { args: { open: true } };

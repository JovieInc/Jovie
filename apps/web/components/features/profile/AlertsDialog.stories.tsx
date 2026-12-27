import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AlertsDialog } from './AlertsDialog';

const meta = {
  title: 'Features/Profile/AlertsDialog',
  component: AlertsDialog,
  parameters: { layout: 'fullscreen' },
  args: {
    title: 'Get Ivo Lindqvist alerts',
    description: 'A short email from Jovie each time new music is out.',
    onClose: () => {},
  },
} satisfies Meta<typeof AlertsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Inline: Story = { args: { inline: true } };
export const LongName: Story = {
  args: {
    title: 'Get An Artist With An Unusually Long Stage Name alerts',
  },
};

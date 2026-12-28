import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { WebsiteBatch } from './WebsiteBatch';

const meta = {
  title: 'Dashboard/Profile/WebsiteBatch',
  component: WebsiteBatch,
  parameters: { layout: 'centered' },
  args: {
    text: 'https://tickets.example/été\nhttps://shop.example',
    onClose: () => {},
    onSave: async () => {},
  },
} satisfies Meta<typeof WebsiteBatch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const InvalidAddress: Story = {
  args: { text: 'https://shop.example\nnot an address' },
};
export const SlowSave: Story = {
  args: { onSave: () => new Promise<void>(() => {}) },
};

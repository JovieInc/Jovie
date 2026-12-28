import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FetchError } from '@/lib/queries/fetch';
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
export const Partial: Story = {
  args: { text: 'https://shop.example\nnot an address' },
};
export const Empty: Story = { args: { text: '' } };
export const Error: Story = { args: { text: 'not an address' } };
export const LongContent: Story = {
  args: { text: `https://tickets.example/${'concert'.repeat(30)}` },
};
export const Rtl: Story = {
  args: { text: 'https://tickets.example/تذاكر' },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
const submit: Story['play'] = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: 'Add to page' }));
};
export const Loading: Story = {
  args: { onSave: () => new Promise<void>(() => {}) },
  play: submit,
};
export const Offline: Story = {
  args: {
    onSave: async () => {
      throw new TypeError('Offline');
    },
  },
  play: submit,
};
export const PermissionDenied: Story = {
  args: {
    onSave: async () => {
      throw new FetchError('Denied', 403, undefined, {
        error: 'Choose a page you own.',
      });
    },
  },
  play: submit,
};

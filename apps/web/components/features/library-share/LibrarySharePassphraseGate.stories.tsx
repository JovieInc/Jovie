import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LibrarySharePassphraseGate } from './LibrarySharePassphraseGate';

const meta = {
  title: 'Features/LibraryShare/LibrarySharePassphraseGate States',
  component: LibrarySharePassphraseGate,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof LibrarySharePassphraseGate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    title: 'Label Review Pack',
    artistName: 'Tim White',
    onUnlock: async () => 'unlocked',
  },
};

export const EmptyPassphrase: Story = {
  args: Default.args,
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LibrarySharePassphraseGate } from './LibrarySharePassphraseGate';

const meta = {
  title: 'Library/LibrarySharePassphraseGate',
  component: LibrarySharePassphraseGate,
  args: {
    title: 'Midnight Drive press kit',
    artistName: 'Tim White',
    onUnlock: async () => false,
  },
} satisfies Meta<typeof LibrarySharePassphraseGate>;

export default meta;

export const Locked: StoryObj<typeof meta> = {};

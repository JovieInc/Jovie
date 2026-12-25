import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ContactSharing } from './ContactSharing';

const meta = {
  title: 'Profile/ContactSharing',
  component: ContactSharing,
  args: {
    artistName: 'Avery',
    artistEmailOptIn: false,
    showArtistEmailSection: true,
    onArtistEmailToggle: fn(),
    phoneSharing: {
      artistId: '11111111-1111-4111-8111-111111111111',
      checked: false,
      pending: false,
      toggle: fn(),
      onVerified: fn(),
    },
  },
} satisfies Meta<typeof ContactSharing>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SeparateSwitches: Story = {};
export const EmailOnly: Story = {
  args: { phoneSharing: undefined, artistEmailOptIn: true },
};

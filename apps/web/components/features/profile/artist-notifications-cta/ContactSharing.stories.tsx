import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ContactSharing, NumberField } from './ContactSharing';

const meta = {
  title: 'Profile/ContactSharing',
  component: NumberField,
  args: {
    artistName: 'Avery',
    checked: true,
    pending: true,
    toggle: fn(),
  },
} satisfies Meta<typeof NumberField>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SeparateSwitches: Story = {
  render: args => (
    <>
      <ContactSharing
        artistName={args.artistName}
        showArtistEmailSection
        artistEmailOptIn={false}
        onArtistEmailToggle={fn()}
      />
      <NumberField {...args} />
    </>
  ),
  args: { pending: false },
};
export const Empty: Story = { args: { pending: false, checked: false } };
export const Loading: Story = {};
export const ErrorState: Story = { args: { failed: true } };
export const Offline: Story = { args: { offline: true } };
export const Partial: Story = { args: { href: 'sms:+12025550122' } };
export const PermissionDenied: Story = {
  render: args => (
    <ContactSharing
      artistName={args.artistName}
      showArtistEmailSection
      artistEmailOptIn
      onArtistEmailToggle={fn()}
    />
  ),
};
export const LongContent: Story = {
  args: { artistName: 'AveryAndTheExtraordinarilyLongArtistName'.repeat(3) },
};
export const Rtl: Story = {
  render: args => (
    <div dir='rtl'>
      <NumberField {...args} />
    </div>
  ),
};

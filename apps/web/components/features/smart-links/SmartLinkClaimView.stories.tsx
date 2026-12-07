import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { SmartLinkClaimView } from './SmartLinkClaimView';

const meta = {
  title: 'Features/SmartLinks/SmartLinkClaimView',
  component: SmartLinkClaimView,
  parameters: { layout: 'fullscreen' },
  args: { code: 'abcd2345', title: 'Midnight Drive' },
} satisfies Meta<typeof SmartLinkClaimView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Two credited artists: one claimable, one already claimed. */
export const MultipleArtists: Story = {
  args: {
    rows: [
      {
        name: 'Nova Reyes',
        profile: { handle: 'novareyes', isClaimed: false },
      },
      { name: 'Kairo', profile: { handle: 'kairo', isClaimed: true } },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'Claim' })).toHaveAttribute(
      'href',
      '/novareyes/claim'
    );
    await expect(canvas.getByText('Claimed')).toBeInTheDocument();
  },
};

/** The profile is still being created: the name shows, nothing links. */
export const SettingUp: Story = {
  args: { rows: [{ name: 'Nova Reyes', profile: null }] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Setting up')).toBeInTheDocument();
    await expect(canvas.queryByRole('link', { name: 'Claim' })).toBeNull();
  },
};

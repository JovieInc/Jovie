import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { SmartLinkClaimView } from './SmartLinkClaimView';

const meta = {
  title: 'Features/SmartLinks/SmartLinkClaimView',
  component: SmartLinkClaimView,
  parameters: { layout: 'fullscreen' },
  args: {
    code: 'abcd2345',
    title: 'Midnight Drive',
    claimAction: async () => undefined,
  },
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

/** No profile yet: pressing Claim puts it up, then opens its claim. */
export const FirstClaim: Story = {
  args: {
    rows: [
      {
        name: 'Nova Reyes',
        spotifyId: '4Z8W4fKeB5YxbusRsdQVPb',
        profile: null,
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Claim' })).toBeVisible();
  },
};

/** The profile could not be put up: say so and keep the button. */
export const ClaimFailed: Story = {
  args: { ...FirstClaim.args, failed: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible();
  },
};

/** The link's credits are still being read: the name shows, nothing links. */
export const SettingUp: Story = {
  args: { rows: [{ name: 'Nova Reyes', profile: null }] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Setting up')).toBeInTheDocument();
    await expect(canvas.queryByRole('link', { name: 'Claim' })).toBeNull();
  },
};

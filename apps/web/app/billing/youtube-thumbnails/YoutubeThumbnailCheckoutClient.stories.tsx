import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { HomepageQueryProvider } from '../../(home)/HomepageQueryProvider';
import { YoutubeThumbnailCheckoutClient } from './YoutubeThumbnailCheckoutClient';

const meta = {
  title: 'Billing/YoutubeThumbnailCheckoutClient',
  component: YoutubeThumbnailCheckoutClient,
  parameters: { layout: 'padded' },
  args: { priceId: 'price_story_founder' },
  decorators: [
    Story => (
      <HomepageQueryProvider>
        <Story />
      </HomepageQueryProvider>
    ),
  ],
} satisfies Meta<typeof YoutubeThumbnailCheckoutClient>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The claim still waits for proof, so the terms sit above the button. */
export const ProofPending: Story = {
  args: { proofPending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('checkout-go-live-terms')
    ).toHaveTextContent(PROOF_PENDING_TERMS);
  },
};

/** The claim is confirmed, so there is nothing to warn about. */
export const Confirmed: Story = {
  args: { proofPending: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('checkout-go-live-terms')).toBeNull();
  },
};

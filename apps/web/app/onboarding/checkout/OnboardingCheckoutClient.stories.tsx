import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { OnboardingCheckoutClient } from './OnboardingCheckoutClient';

const meta = {
  title: 'Onboarding/OnboardingCheckoutClient',
  component: OnboardingCheckoutClient,
  parameters: { layout: 'fullscreen' },
  args: {
    plan: 'pro',
    profileId: null,
    monthlyPriceId: 'price_story_monthly',
    annualPriceId: null,
    monthlyAmount: 1200,
    annualAmount: null,
    displayName: 'Neon Harbor',
    username: 'neonharbor',
    avatarUrl: null,
    spotifyFollowers: null,
    isDefaultUpsell: false,
  },
} satisfies Meta<typeof OnboardingCheckoutClient>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The claim still waits for proof, so the terms come before the price. */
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
  args: { proofPending: false, profileLive: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('checkout-go-live-terms')).toBeNull();
  },
};

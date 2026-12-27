import '../../../styles/system-b-app.css';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  STORY_PREVIEW,
  STORY_PREVIEW_LONG_NAME,
  STORY_PREVIEW_NO_PHOTO,
} from '@/components/organisms/billing/upgrade-story-fixtures';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { PLAN_PRICES, toCents } from '@/lib/config/plan-prices';
import { OnboardingCheckoutClient } from './OnboardingCheckoutClient';

/**
 * Every state of the upgrade decision (JOV-17982). Price and terms come from
 * claims.ts; the page below is the demo artist's (JOV-17950).
 */
const meta = {
  title: 'Onboarding/OnboardingCheckoutClient',
  component: OnboardingCheckoutClient,
  parameters: { layout: 'fullscreen' },
  args: {
    plan: 'pro',
    profileId: null,
    monthlyPriceId: 'price_story_month',
    annualPriceId: null,
    monthlyAmount: toCents(PLAN_PRICES.pro.monthly),
    annualAmount: null,
    spotifyFollowers: 48_200,
    isDefaultUpsell: true,
    profileLive: true,
    preview: STORY_PREVIEW,
  },
} satisfies Meta<typeof OnboardingCheckoutClient>;

export default meta;

type ApiMockWindow = Window & {
  __jovieApiMock?: (request: { url: URL }) => Response | undefined;
};

/** Stripe refuses the card, so the checkout route answers with its error. */
function DeclinedCardBoundary({ children }: { readonly children: ReactNode }) {
  useEffect(() => {
    const apiWindow = window as ApiMockWindow;
    const previous = apiWindow.__jovieApiMock;
    apiWindow.__jovieApiMock = ({ url }) =>
      url.pathname === '/api/stripe/checkout'
        ? Response.json({ error: 'Your card was declined.' }, { status: 402 })
        : previous?.({ url });
    return () => {
      apiWindow.__jovieApiMock = previous;
    };
  }, []);
  return children;
}

const withDeclinedCard: Decorator = Story => (
  <DeclinedCardBoundary>
    <Story />
  </DeclinedCardBoundary>
);
type Story = StoryObj<typeof meta>;

export const Offer: Story = { args: { trialDaysRemaining: 9 } };

export const TrialOver: Story = { args: { trialDaysRemaining: null } };

export const YearlyPriceOn: Story = {
  args: { annualPriceId: 'price_story_year', annualAmount: 9600 },
};

/** The claim still waits for proof, so the terms come before the price. */
export const ProofPending: Story = {
  args: { profileLive: false, proofPending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('checkout-go-live-terms')
    ).toHaveTextContent(PROOF_PENDING_TERMS);
  },
};

/** The separate checkout tab opens an explicit purchase before approval. */
export const PendingArtistPaidIntent: Story = {
  ...ProofPending,
  args: {
    ...ProofPending.args,
    isDefaultUpsell: false,
    preview: STORY_PREVIEW_NO_PHOTO,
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

export const AlreadyOnPlan: Story = { args: { alreadyOnPlan: true } };

export const NoPhoto: Story = { args: { preview: STORY_PREVIEW_NO_PHOTO } };

export const LongArtistName: Story = {
  args: {
    preview: {
      ...STORY_PREVIEW_LONG_NAME,
      artist: {
        ...STORY_PREVIEW_LONG_NAME.artist,
        displayName:
          STORY_PREVIEW_LONG_NAME.artist.displayName?.slice(0, 40) ?? null,
      },
    },
  },
};

export const PaymentDeclined: Story = {
  decorators: [withDeclinedCard],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', {
        name: `Start for $${PLAN_PRICES.pro.monthly}`,
      })
    );
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Your card was declined.'
    );
  },
};

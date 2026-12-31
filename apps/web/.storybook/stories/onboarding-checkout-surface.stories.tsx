import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { OnboardingCheckoutClient } from '@/app/onboarding/checkout/OnboardingCheckoutClient';
import { paywall } from '@/lib/billing/offer/paywall';
import type { UpgradePreview } from '@/lib/billing/upgrade-preview';
import { previewArtistName } from '@/lib/billing/upgrade-preview';
import {
  type OnboardingCatalogPreview,
  toPreviewPublicReleases,
} from '@/lib/onboarding/catalog-preview';

/**
 * /onboarding/checkout across live-profile upsells and proofPending (<50k
 * unproven Spotify claim) catalog previews, verifying that "live" copy is
 * suppressed while the artist's own page, drawn from stored catalog releases,
 * stays below the offer.
 *
 * Server page also records durable onboarding_checkout_shown for company-state;
 * this client surface is the rendered checkout proof for that route.
 */
const catalogFixture: OnboardingCatalogPreview = {
  total: 2,
  releases: [
    {
      id: 'rel-1',
      title: 'Night Drive',
      releaseDate: '2026-09-14',
      releaseType: 'single',
      artworkUrl: null,
      spotifyUrl: 'https://open.spotify.com/album/rel-1',
    },
    {
      id: 'rel-2',
      title: 'Static Bloom',
      releaseDate: '2025-11-02',
      releaseType: 'album',
      artworkUrl: null,
      spotifyUrl: 'https://open.spotify.com/album/rel-2',
    },
  ],
};

const previewFixture: UpgradePreview = {
  artist: {
    id: '00000000-0000-4000-8000-000000000001',
    username: 'signalartist',
    displayName: 'Signal Artist',
    avatarUrl: null,
    bio: null,
    isVerified: false,
  },
  releases: toPreviewPublicReleases(catalogFixture, 'Signal Artist'),
};

const meta = {
  title: 'Pages/Onboarding/Checkout Surface',
  component: OnboardingCheckoutClient,
  parameters: {
    layout: 'fullscreen',
    chromatic: { viewports: [390, 1440] },
    nextjs: {
      appDirectory: true,
      navigation: {
        pathname: '/onboarding/checkout',
      },
    },
  },
  args: {
    plan: 'pro',
    profileId: '00000000-0000-4000-8000-000000000001',
    monthlyPriceId: 'price_monthly_pro',
    annualPriceId: 'price_annual_pro',
    monthlyAmount: 1900,
    annualAmount: 18000,
    spotifyFollowers: 1840,
    isDefaultUpsell: true,
    profileLive: true,
    proofPending: false,
    preview: previewFixture,
  },
} satisfies Meta<typeof OnboardingCheckoutClient>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LiveProfileWithCatalog: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const preview = args.preview ?? previewFixture;
    const name = previewArtistName(preview.artist);
    await expect(
      await canvas.findByRole(
        'figure',
        {
          name: paywall.previewLabel(name, preview.artist.username),
        },
        { timeout: 15_000 }
      )
    ).toBeVisible();
  },
};

export const ProofPendingLowReachWithCatalog: Story = {
  args: {
    profileLive: false,
    proofPending: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId(
        'upgrade-profile-preview',
        {},
        { timeout: 15_000 }
      )
    ).toBeVisible();
    await expect(canvas.getByTestId('checkout-go-live-terms')).toBeVisible();
  },
};

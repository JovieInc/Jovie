import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import { CHECKOUT_PENDING_COPY } from '@/app/billing/success/checkout-success-state';
import { APP_ROUTES } from '@/constants/routes';
import { paidScreen } from '@/lib/billing/offer/paid';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { UpgradeConfirmation } from './UpgradeConfirmation';
import { UpgradeProfilePreview } from './UpgradeProfilePreview';
import {
  STORY_PREVIEW,
  STORY_PREVIEW_LONG_NAME,
  STORY_PREVIEW_NO_PHOTO,
} from './upgrade-story-fixtures';

/**
 * Every state of the screen after paying (JOV-17982). Words come from
 * checkout-success-state.ts; the page is the demo artist's (JOV-17950).
 */
const meta = {
  title: 'Organisms/Billing/UpgradeConfirmation',
  component: UpgradeConfirmation,
  parameters: { layout: 'fullscreen' },
  args: {
    kind: 'success',
    title: paidScreen.title,
    subtitle: paidScreen.noEmails,
    primary: { label: paidScreen.open, href: '/app' },
    secondary: null,
    status: 'Paid $20.00. Renews January 26.',
    verification: {
      label: 'Request Verified Badge',
      disabled: false,
      onRequest: fn(),
    },
    preview: <UpgradeProfilePreview preview={STORY_PREVIEW} />,
  },
} satisfies Meta<typeof UpgradeConfirmation>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PaidWithReleaseComing: Story = {};

export const PaidNothingComing: Story = {
  args: {
    primary: { label: 'Open Page', href: '/artist' },
    secondary: { label: 'Open Jovie', href: '/app' },
  },
};

export const LoadingStillConfirming: Story = {
  args: {
    kind: 'pending',
    ...CHECKOUT_PENDING_COPY,
    primary: null,
    status: undefined,
    verification: undefined,
  },
};

export const ErrorPaymentDeclined: Story = {
  args: {
    kind: 'recovery',
    primary: null,
    secondary: null,
    title: "Payment didn't go through",
    subtitle:
      'Nothing was charged. Your checkout is still open, so you can try again.',
    openCheckoutUrl: 'https://checkout.stripe.com/c/pay/cs_story',
    onCheckAgain: fn(),
  },
};

export const OfflineNotConfirmed: Story = {
  args: {
    kind: 'recovery',
    title: "We couldn't check your payment yet",
    subtitle: 'Check again before you pay a second time',
    primary: null,
    secondary: { label: 'Open Jovie', href: '/app' },
    onCheckAgain: fn(),
  },
};

export const Activating: Story = {
  args: {
    kind: 'recovery',
    title: 'Payment received',
    subtitle: "We're turning your plan on. You can open Jovie now.",
    primary: { label: 'Open Jovie', href: '/app' },
    onCheckAgain: fn(),
  },
};

export const PartialProfileNotVerifiedYet: Story = {
  args: {
    subtitle: PROOF_PENDING_TERMS,
    primary: { label: 'Open Jovie', href: '/app' },
    secondary: null,
  },
};

export const NoPhoto: Story = {
  args: { preview: <UpgradeProfilePreview preview={STORY_PREVIEW_NO_PHOTO} /> },
};

export const LongContentArtistName: Story = {
  args: {
    preview: <UpgradeProfilePreview preview={STORY_PREVIEW_LONG_NAME} />,
  },
};

export const VerificationRequested: Story = {
  args: {
    verification: {
      label: 'Verification Requested',
      disabled: true,
      onRequest: fn(),
    },
    feedback: 'Request sent. Our team has been notified.',
  },
};

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl'>
      <Story />
    </div>
  );
}

export const Rtl: Story = { decorators: [RtlFrame] };

export const SignedOutPayment: Story = {
  args: {
    kind: 'recovery',
    title: 'Payment received',
    subtitle: 'Sign in to open Jovie with the account you used at checkout.',
    primary: { label: 'Sign In', href: '/signin' },
  },
};

export const ExportAvailable: Story = {
  args: {
    subtitle: paidScreen.withEmails,
    primary: {
      label: paidScreen.download,
      href: APP_ROUTES.CONTACTS_AUDIENCE_LIST,
    },
  },
};
const verifiedArtist = { ...STORY_PREVIEW.artist, isVerified: true };
export const BadgeAlreadyOn: Story = {
  args: {
    subtitle: paidScreen.verified,
    verification: null,
    preview: (
      <UpgradeProfilePreview
        preview={{ ...STORY_PREVIEW, artist: verifiedArtist }}
      />
    ),
  },
};

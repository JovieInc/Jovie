import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { ReceiptContext } from '@/components/organisms/billing/UpgradeConfirmation';
import { UpgradeProfilePreview } from '@/components/organisms/billing/UpgradeProfilePreview';
import { STORY_PREVIEW } from '@/components/organisms/billing/upgrade-story-fixtures';
import {
  artistProofStage,
  withMoreProofRequested,
  withNewProofCode,
  withProofSent,
} from '@/lib/claim/artist-proof';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import {
  buildClaimVerificationRequest,
  type ClaimVerificationRecord,
} from '@/lib/claim/claim-verification';
import { USERNAME_MAX_LENGTH } from '@/lib/validation/username-core';
import { ClaimStatusScreen } from './ClaimStatusScreen';
import { claimView } from './claim-status';

const NOW = new Date('2026-12-24T08:00:00.000Z');
const TWO_DAYS_LATER = new Date('2026-12-26T08:00:00.000Z');
const CODE = 'jovie-verify-7KQ2M9XA';

function must<T>(value: T | null): T {
  if (value === null) throw new Error('The story claim is not valid.');
  return value;
}

const asked = buildClaimVerificationRequest({
  spotifyArtistId: '06HL4z0CvFAxyc27GXpf02',
  artistName: 'Neon Harbor',
  reach: 3_200,
  paid: false,
  proofOnly: true,
  now: NOW,
});
const withCode = must(withNewProofCode(asked, CODE, NOW));
const sent = must(
  withProofSent(withCode, { code: CODE, place: 'instagram_bio', now: NOW })
);

const proofOf = (record: ClaimVerificationRecord) =>
  claimView(
    {
      profileId: 'story-profile',
      handle: 'neonharbor',
      record,
      stage: must(artistProofStage(record)),
    },
    NOW
  );

const meta = {
  title: 'Claim/ClaimStatusScreen',
  component: ClaimStatusScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    proof: proofOf(withCode),
    now: NOW,
    error: null,
    getCodeAction: async () => undefined,
    sendProofAction: async () => undefined,
  },
} satisfies Meta<typeof ClaimStatusScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PartialWaitingForSpotify: Story = {
  args: { proof: null, waitingForSpotify: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('link', { name: 'Check Again' })
    ).toHaveAttribute('href', CLAIM_STATUS_HREF);
    await expect(
      canvas.getByRole('link', { name: 'Open Jovie' })
    ).toBeVisible();
    await expect(
      canvas.queryByText('Nothing to confirm')
    ).not.toBeInTheDocument();
  },
};

/** No claim is waiting on this account. */
export const EmptyNoClaim: Story = { args: { proof: null } };

/** The artist has not asked for a code yet. */
export const CodeNeeded: Story = { args: { proof: proofOf(asked) } };

/** The text to paste and every place it can go. */
export const CodeIssued: Story = {};

/** The artist sent an old code. */
export const ErrorOldCode: Story = { args: { error: 'old_code' } };

/** The change was not saved. */
export const ErrorNotSaved: Story = { args: { error: 'not_saved' } };

/** The longest handle we allow still leaves the code readable. */
export const LongContentHandle: Story = {
  args: {
    proof: { ...proofOf(withCode), handle: 'n'.repeat(USERNAME_MAX_LENGTH) },
  },
};

export const RtlCodeIssued: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

/** Proof is in and a person is checking it. */
export const Paid: Story = {
  args: { paidCheckout: true },
  decorators: [
    Story => (
      <ReceiptContext.Provider value='Paid $20.00. Renews January 26.'>
        <Story />
      </ReceiptContext.Provider>
    ),
  ],
};
export const ProofSent: Story = {
  args: {
    proof: proofOf({ ...sent, paidAt: NOW.toISOString() }),
    preview: <UpgradeProfilePreview preview={STORY_PREVIEW} />,
  },
};

/** The artist came back to the steps to copy the code or change their answer. */
export const BackToSteps: Story = {
  args: { proof: proofOf(sent), backToSteps: true },
};

/** The 24 hours we promised have passed. */
export const ReviewLate: Story = {
  args: { proof: proofOf(sent), now: TWO_DAYS_LATER },
};

/** The reviewer asked for more proof, with a new code. */
export const MoreProofNeeded: Story = {
  args: {
    proof: proofOf(
      must(withMoreProofRequested(sent, 'jovie-verify-P4T8W2ZC', NOW))
    ),
  },
};

/** We turned the claim down and refunded the payment. */
export const TurnedDown: Story = {
  args: {
    proof: {
      ...proofOf({ ...sent, paidAt: NOW.toISOString(), status: 'rejected' }),
      refundStatus: 'succeeded',
    },
  },
};

export const RefundPending: Story = {
  args: {
    proof: {
      ...proofOf({ ...sent, paidAt: NOW.toISOString(), status: 'rejected' }),
      refundStatus: 'pending',
    },
  },
};

/** We confirmed the artist. */
export const Approved: Story = {
  args: {
    proof: proofOf({ ...sent, paidAt: NOW.toISOString(), status: 'verified' }),
    isPublic: true,
    canRequestBadge: true,
    preview: <UpgradeProfilePreview preview={STORY_PREVIEW} />,
  },
};

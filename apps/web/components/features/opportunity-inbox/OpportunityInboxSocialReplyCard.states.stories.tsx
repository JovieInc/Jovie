import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import type { OpportunityInboxCardViewModel } from '@/lib/connectors/opportunity-inbox-types';
import { OpportunityInboxSocialReplyCard } from './OpportunityInboxSocialReplyCard';

const socialReply = {
  platform: 'Instagram',
  authorLabel: '@maya.wav',
  typeLabel: 'Collab Request',
  inboundText: 'Loved the new track — would you be down to collab on a remix?',
  draftedText:
    'Thank you so much! I love what you did on "Ghostline" — dropping you a DM about collab windows this month.',
  sourceUrl: 'https://instagram.com/p/abc123',
  executionState: 'pending' as const,
  revisionCount: 0,
};

const card: OpportunityInboxCardViewModel = {
  id: 'reply-1',
  sourceKind: 'social_reply.draft',
  signalType: 'fan_reply',
  typeLabel: 'Fan Reply',
  createdAt: '2026-09-30T10:00:00.000Z',
  title: 'Reply to Maya on Instagram',
  why: 'Inbound collab request drafted from your saved tone profile. Nothing sends until you approve.',
  primaryActionLabel: 'Approve Reply',
  status: 'pending',
  category: 'social_reply',
  socialReply,
};

const meta = {
  title: 'Features/Opportunity Inbox/Social Reply Review/States',
  component: OpportunityInboxSocialReplyCard,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='mx-auto min-h-176 w-full max-w-3xl bg-surface-page p-6'>
        <Story />
      </div>
    ),
  ],
  args: { card, onApprove: fn(), onDismiss: fn(), onRevise: fn() },
} satisfies Meta<typeof OpportunityInboxSocialReplyCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Empty: the card carries no social reply payload, so nothing is reviewed.
 */
export const EmptyNoReplyPayload: Story = {
  args: { card: { ...card, socialReply: undefined } },
};

/**
 * Error: the parent keeps the card busy after a failed action so a retry
 * cannot double-submit; every action and the revision field stay disabled.
 */
export const ErrorActionBusy: Story = {
  args: { isRevising: true },
};

/** Partial: a reply without a source URL, type label or execution state. */
export const PartialWithoutSource: Story = {
  args: {
    card: {
      ...card,
      socialReply: {
        ...socialReply,
        sourceUrl: null,
        typeLabel: null,
        executionState: null,
      } as typeof socialReply,
    },
  },
};

/** Long content: a long inbound message and draft in the review card. */
export const LongContentDraft: Story = {
  args: {
    card: {
      ...card,
      socialReply: {
        ...socialReply,
        inboundText:
          'Loved the new track — I have been playing it on my late-night show for three weeks and the listeners keep asking where it came from. Would you be down to collab on a remix of the title track, or even just a guest mix?',
        draftedText:
          'Thank you so much! I love what you did on "Ghostline" and I have been following the show. Let us find a collab window this month — I will drop you a DM with three dates that work around the tour.',
      },
    },
  },
};

/** Offline: the approve request never reaches the network; the card stays busy. */
export const OfflineApprovePending: Story = {
  args: { isApproving: true },
};

/**
 * Permission denied: the card is being dismissed, so acting on it is
 * withdrawn until the parent settles the request.
 */
export const PermissionDeniedDismissing: Story = {
  args: { isDismissing: true },
};

/** Rtl: the review card mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: {
    card: {
      ...card,
      title: 'الرد على مايا على إنستغرام',
      socialReply: {
        ...socialReply,
        inboundText: 'أحببت المقطع الجديد — هل ترغب في تعاون على ريمكس؟',
        draftedText: 'شكراً جزيلاً! أحببت عملك — سأرسل لك رسالة بتواريخ التعاون.',
      },
    },
  },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};

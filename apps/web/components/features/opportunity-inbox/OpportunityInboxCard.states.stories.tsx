import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { OpportunityInboxCard } from './OpportunityInboxCard';

const baseCard = {
  id: 'card-state',
  sourceKind: 'test.suggestion',
  signalType: 'other' as const,
  typeLabel: 'Suggestion',
  createdAt: '2026-09-01T18:00:00.000Z',
  title: 'Detroit listeners up 340% — book a show',
  why: 'Promoter email matched your Detroit growth spike.',
  primaryActionLabel: 'Review pitch',
  status: 'pending' as const,
  category: 'suggestion' as const,
};

const meta = {
  title: 'Features/OpportunityInbox/Card/States',
  component: OpportunityInboxCard,
  parameters: { layout: 'padded' },
  args: {
    card: baseCard,
    onApprove: fn(),
    onDismiss: fn(),
    onFeedback: fn(),
  },
  decorators: [
    function InboxCardFrameDecorator(Story) {
      return (
        <div className='w-full max-w-xl bg-base p-4 text-primary-token'>
          <Story />
        </div>
      );
    },
  ],
} satisfies Meta<typeof OpportunityInboxCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a suggestion carrying no optional source detail or visual. */
export const EmptyNoSourceDetail: Story = {
  args: {
    card: {
      ...baseCard,
      why: '',
      visual: undefined,
      brandDealRankingScore: undefined,
    },
  },
};

/**
 * Error: the parent keeps the card busy after a failed action so a retry
 * cannot double-submit. Every action and the comment field stay disabled.
 */
export const ErrorActionBusy: Story = {
  args: { isSubmittingFeedback: true },
};

/** Partial: only the required fields, no optional signal source. */
export const PartialRequiredOnly: Story = {
  args: { card: { ...baseCard, sourceKind: undefined } },
};

/** Long content: a long title and rationale inside the editorial card. */
export const LongContentTitle: Story = {
  args: {
    card: {
      ...baseCard,
      title:
        'Detroit listeners up 340% after the late-night radio feature — a promoter with three venue holds wants a full tour',
      why: 'A promoter email matched your Detroit growth spike and listed three venues with holds, each with a different capacity and a different share of the door.',
    },
  },
};

/** Offline: an approve request never reaches the network, so the card stays busy. */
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

/** Rtl: the card mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: {
    card: {
      ...baseCard,
      title: 'زيادة المستمعين في ديترويت بنسبة ٣٤٠٪',
      why: 'تطابق بريد المروج مع زيادة النمو في ديترويت.',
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

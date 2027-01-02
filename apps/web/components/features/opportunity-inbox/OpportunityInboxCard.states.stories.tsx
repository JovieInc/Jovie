import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import type { OpportunityInboxCardViewModel } from '@/lib/connectors/opportunity-inbox-types';
import { OpportunityInboxCard } from './OpportunityInboxCard';

const baseCard: OpportunityInboxCardViewModel = {
  id: 'card-states-1',
  signalType: 'funding',
  typeLabel: 'Funding',
  createdAt: '2026-06-28T10:00:00.000Z',
  title: 'NYFA Artist Fellowship',
  why: 'Your profile matches music composition and New York residency.',
  primaryActionLabel: 'Review application',
  status: 'pending',
  category: 'funding',
};

const withCardWidth: Decorator = function WithCardWidth(Story) {
  return (
    <div className='w-full max-w-xl'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Features/OpportunityInbox/Card/States',
  component: OpportunityInboxCard,
  parameters: { layout: 'padded' },
  decorators: [withCardWidth],
  args: {
    card: baseCard,
    onApprove: fn(),
    onDismiss: fn(),
    onFeedback: fn(),
  },
} satisfies Meta<typeof OpportunityInboxCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: only the required props; handlers and pending defaults fill the rest. */
export const PartialRequiredOnly: Story = {};

/** Long content: title and rationale past one line. */
export const LongContentTitleAndWhy: Story = {
  args: {
    card: {
      ...baseCard,
      title:
        'Mid Atlantic Arts Jazz Forward fellowship for composers touring independent venues across the region',
      why: 'Your recent release growth in Washington DC and Philadelphia matched this program’s eligibility for jazz-forward touring artists.',
    },
  },
};

/** Right-to-left: Arabic copy in an RTL document. */
export const RtlArabicCopy: Story = {
  args: {
    card: {
      ...baseCard,
      title: 'منحة فنية لموسيقيين مستقلين',
      why: 'ملفك يطابق برنامج التمويل للمؤلفين في نيويورك.',
    },
  },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar' className='w-full max-w-xl'>
          <Story />
        </div>
      );
    },
  ],
};

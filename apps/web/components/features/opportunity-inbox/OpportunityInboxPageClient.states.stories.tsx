import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  DASHBOARD_FIXTURE_PROFILE_ID,
  withDashboardProviders,
} from '@/.storybook/dashboard-fixtures';
import type { OpportunityInboxCardViewModel } from '@/lib/connectors/opportunity-inbox-types';
import { OpportunityInboxPageClient } from './OpportunityInboxPageClient';

const card = (
  overrides: Partial<OpportunityInboxCardViewModel> = {}
): OpportunityInboxCardViewModel => ({
  id: 'card-state',
  sourceKind: 'test.suggestion',
  signalType: 'other' as const,
  typeLabel: 'Suggestion',
  createdAt: '2026-09-01T18:00:00.000Z',
  title: 'Detroit listeners up 340% — book a show',
  why: 'Promoter email matched your Detroit growth spike.',
  primaryActionLabel: 'Review pitch',
  status: 'pending',
  category: 'suggestion',
  ...overrides,
});

const meta = {
  title: 'Dashboard/Opportunity Inbox/Page Client/States',
  component: OpportunityInboxPageClient,
  parameters: { layout: 'fullscreen' },
  decorators: [
    withDashboardProviders,
    Story => (
      <div className='flex h-screen flex-col bg-base'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof OpportunityInboxPageClient>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Error: the inbox read failed, so the page offers a retry. */
export const ErrorInboxUnavailable: Story = {
  args: {
    inbox: {
      cards: [],
      emptyActionCards: [],
      availability: {
        suggestedActions: 'unknown',
        tourDates: 'unknown',
      },
    },
    profileId: DASHBOARD_FIXTURE_PROFILE_ID,
    connectedDSPs: [],
    initialLinks: [],
  },
};

/** Long content: long opportunity titles wrap inside the card stack. */
export const LongContentCard: Story = {
  args: {
    inbox: {
      cards: [
        card({
          title:
            'Detroit listeners up 340% after the late-night radio feature — a promoter with three venue holds wants a full tour',
          why: 'A promoter email matched your Detroit growth spike and listed three venues with holds, each with a different capacity and a different share of the door.',
        }),
      ],
      emptyActionCards: [],
      availability: {
        suggestedActions: 'available',
        tourDates: 'not_requested',
      },
    },
    profileId: DASHBOARD_FIXTURE_PROFILE_ID,
    connectedDSPs: [],
    initialLinks: [],
  },
};

/** Offline: loaded cards stay while the rest of the inbox cannot be checked. */
export const OfflinePartialRead: Story = {
  args: {
    inbox: {
      cards: [card()],
      emptyActionCards: [],
      availability: {
        suggestedActions: 'unknown',
        tourDates: 'available',
      },
    },
    profileId: DASHBOARD_FIXTURE_PROFILE_ID,
    connectedDSPs: [],
    initialLinks: [],
  },
};

/** Permission denied: the plan does not include the inbox read yet. */
export const PermissionDeniedNotRequested: Story = {
  args: {
    inbox: {
      cards: [],
      emptyActionCards: [],
      availability: {
        suggestedActions: 'unknown',
        tourDates: 'not_requested',
      },
    },
    profileId: DASHBOARD_FIXTURE_PROFILE_ID,
    connectedDSPs: [],
    initialLinks: [],
  },
};

/** Rtl: the inbox mirrors under a right-to-left document. */
export const RtlInbox: Story = {
  args: {
    inbox: {
      cards: [card({ title: 'زيادة المستمعين في ديترويت بنسبة ٣٤٠٪' })],
      emptyActionCards: [],
      availability: {
        suggestedActions: 'available',
        tourDates: 'not_requested',
      },
    },
    profileId: DASHBOARD_FIXTURE_PROFILE_ID,
    connectedDSPs: [],
    initialLinks: [],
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

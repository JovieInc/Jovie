import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { createSignedInApiMock } from '@/.storybook/signed-in-session';
import { OnboardingClaimHandoffProvider } from '@/hooks/useOnboardingClaimHandoff';
import { ChatProposeNextStepCard } from './ChatProposeNextStepCard';
import { OnboardingStepFrame } from './OnboardingStepFrame';
import { savePreview } from './onboardingChatHelpers';

const meta = {
  title: 'Features/Onboarding/ChatProposeNextStepCard',
  component: ChatProposeNextStepCard,
  parameters: {
    layout: 'centered',
  },
} satisfies Meta<typeof ChatProposeNextStepCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InstantAccess: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'instant_access',
        rationale: 'High-intent artist with an active release.',
        score: 0.92,
      },
    },
  },
};

export const Waitlist: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'waitlist',
        rationale: 'Early-stage artist, low urgency.',
        score: 0.34,
      },
    },
  },
};

/** Full Reserve gate composition: quiet intro + optional chips + compact AuthShell. */
export const WaitlistReserveGate: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'waitlist',
        rationale: 'Early-stage artist, low urgency.',
        score: 0.34,
      },
    },
    claimHandle: 'noravale',
  },
  parameters: {
    layout: 'fullscreen',
    backgrounds: { default: 'dark' },
  },
  decorators: [
    Story => (
      <div className='min-h-screen bg-surface-0 px-4 py-6 text-primary-token'>
        <div className='mx-auto max-w-md'>
          <Story />
        </div>
      </div>
    ),
  ],
};

export const NeedsMoreInfo: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'needs_more_info',
        rationale: 'Not enough signal yet.',
        score: 0.5,
      },
    },
  },
};

/** The model needs another answer: the card renders nothing and the chat keeps asking. */
export const EmptyWhileGatheringInfo: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'needs_more_info',
        rationale: 'Not enough signal yet.',
        score: 0.5,
      },
    },
  },
};

/** A long handle the conversation settled on, carried into the sign-up heading. */
export const LongContentClaimHandle: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'instant_access',
        rationale: 'High-intent artist with an active release.',
        score: 0.92,
      },
    },
    claimHandle: 'theextraordinarilylongartistnamethatkeepsgoing',
  },
};

/** The waitlist sign-up copy inside a right-to-left page. */
export const RtlWaitlist: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'waitlist',
        rationale: 'Early-stage artist, low urgency.',
        score: 0.34,
      },
    },
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};

function saving(status: 'pending' | 'error' | 'retry-after-webhook'): Story {
  return {
    args: {
      ...InstantAccess.args,
      claimHandle: 'noravale',
      savePage: {
        editAddress: fn(),
        flowId: status,
        preview: savePreview('noravale', null, 'Nora Vale'),
      },
    },
    parameters: { layout: 'fullscreen' },
    beforeEach() {
      const host = window as Window & {
        __jovieApiMock?: ReturnType<typeof createSignedInApiMock>;
      };
      const previous = host.__jovieApiMock;
      host.__jovieApiMock = createSignedInApiMock({
        username: 'noravale',
        name: 'Nora Vale',
        email: 'nora@example.com',
      });
      return () => {
        host.__jovieApiMock = previous;
      };
    },
    decorators: [
      Story => (
        <OnboardingClaimHandoffProvider status={status}>
          <OnboardingStepFrame>
            <Story />
          </OnboardingStepFrame>
        </OnboardingClaimHandoffProvider>
      ),
    ],
  };
}

export const LoadingClaim: Story = saving('pending');
export const PartialAwaitingAccount: Story = saving('retry-after-webhook');
export const OfflineClaimFailed: Story = saving('error');
/** Signup reached capacity before the visitor chose a handle. */
export const PartialSignupAtCapacity: Story = {
  args: {
    payload: {
      action: 'propose_next_step',
      decision: {
        kind: 'waitlist',
        goldenPathHold: 'hold_capacity_full',
        rationale: 'Daily signup limit reached.',
        score: 0,
      },
    },
  },
};

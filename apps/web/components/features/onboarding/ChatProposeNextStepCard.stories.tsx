import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ChatProposeNextStepCard } from './ChatProposeNextStepCard';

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
    claimHandle: 'daftpunk',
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

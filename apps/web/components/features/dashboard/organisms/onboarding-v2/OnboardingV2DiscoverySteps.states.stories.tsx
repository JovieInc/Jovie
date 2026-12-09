import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  createStepContext,
  SPARSE_SNAPSHOT,
} from './fixtures/onboardingV2StepContext';
import { OnboardingV2DiscoveryStep } from './OnboardingV2DiscoverySteps';

const withFrame: Decorator = function DiscoveryFrameDecorator(Story) {
  return (
    <div className='w-full max-w-2xl bg-page p-8 text-primary-token'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Features/Dashboard/Onboarding/OnboardingV2DiscoverySteps/States',
  component: OnboardingV2DiscoveryStep,
  parameters: { layout: 'centered' },
  decorators: [withFrame],
  args: {
    ctx: createStepContext({
      currentStep: 'dsp',
      discoverySnapshot: SPARSE_SNAPSHOT,
    }),
  },
} satisfies Meta<typeof OnboardingV2DiscoveryStep>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the discovery job is still running, so matches are pending. */
export const LoadingDiscoveryJob: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'dsp',
      discoverySnapshot: {
        ...SPARSE_SNAPSHOT,
        dspItems: [],
        hasPendingDiscoveryJob: true,
      },
    }),
  },
};

/** Empty: the discovery pass found no additional DSP matches. */
export const EmptyNoDspMatches: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'dsp',
      discoverySnapshot: { ...SPARSE_SNAPSHOT, dspItems: [] },
    }),
  },
};

/** Error: the discovery request failed before any match arrived. */
export const ErrorDiscoveryFailed: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'dsp',
      discoveryError: 'Failed to load onboarding discovery.',
    }),
  },
};

/** Partial: a match without an artist URL offers no Open action. */
export const PartialMatchWithoutUrl: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'dsp',
      discoverySnapshot: {
        ...SPARSE_SNAPSHOT,
        dspItems: SPARSE_SNAPSHOT.dspItems.map(item => ({
          ...item,
          externalArtistUrl: null,
        })),
      },
    }),
  },
};

/** Long content: a long matched artist name truncates inside the panel. */
export const LongContentArtistName: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'dsp',
      discoverySnapshot: {
        ...SPARSE_SNAPSHOT,
        dspItems: SPARSE_SNAPSHOT.dspItems.map(item => ({
          ...item,
          externalArtistName:
            'The Extraordinarily Long Named Collective of the Northern Lights',
        })),
      },
    }),
  },
};

/** Offline: discovery could not reach the network. */
export const OfflineDiscoveryUnavailable: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'social',
      discoveryError:
        'We could not reach music services. Check your connection.',
    }),
  },
};

/** Rtl: the step mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'dsp',
      discoverySnapshot: {
        ...SPARSE_SNAPSHOT,
        dspItems: SPARSE_SNAPSHOT.dspItems.map(item => ({
          ...item,
          externalArtistName: 'أفري ستون',
        })),
      },
    }),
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

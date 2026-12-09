import { Button } from '@jovie/ui';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { InfoBox } from '@/components/molecules/InfoBox';
import {
  EmptyState,
  FlatPanel,
  OnboardingSidebar,
  StepFrame,
} from './OnboardingV2Panels';

const withFrame: Decorator = function PanelFrameDecorator(Story) {
  return (
    <div className='w-full max-w-2xl bg-page p-8 text-primary-token'>
      <Story />
    </div>
  );
};

const steps = [
  { id: 'handle' as const, label: 'Handle' },
  { id: 'spotify' as const, label: 'Spotify' },
  { id: 'upgrade' as const, label: 'Plan' },
  { id: 'profile-ready' as const, label: 'Finish' },
];

const meta = {
  title: 'Features/Dashboard/Onboarding/OnboardingV2Panels/States',
  component: OnboardingSidebar,
  parameters: { layout: 'centered' },
  decorators: [withFrame],
  args: { currentStep: 'spotify', onBack: () => {}, steps },
} satisfies Meta<typeof OnboardingSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Loading: the step frame whose panel content is a pending discovery
 * placeholder, exactly as the discovery step renders it while it waits.
 */
export const LoadingDiscoveryPlaceholder: Story = {
  render: () => (
    <StepFrame title='Review DSP matches' prompt='Checking your platforms.'>
      <EmptyState
        title='Still discovering DSPs'
        body='We are checking your other music platforms now.'
      />
    </StepFrame>
  ),
};

/** Empty: a panel with nothing to show yet. */
export const EmptyPanel: Story = {
  render: () => (
    <StepFrame title='Review social links'>
      <EmptyState
        title='No social suggestions yet'
        body='We did not find any social suggestions in this onboarding pass.'
      />
    </StepFrame>
  ),
};

/** Partial: a flat panel with only the provider and a suggested status. */
export const PartialFlatPanel: Story = {
  render: () => (
    <StepFrame title='Review DSP matches'>
      <FlatPanel>
        <p className='text-2xs font-semibold text-tertiary-token'>Spotify</p>
        <p className='text-base font-semibold text-primary-token'>
          Suggested artist
        </p>
      </FlatPanel>
    </StepFrame>
  ),
};

/** Long content: a title and panel copy that wrap without clipping. */
export const LongContentTitle: Story = {
  render: () => (
    <StepFrame
      title='Review every DSP match Jovie found across the platforms you publish on'
      prompt='Each match is listed with its provider, the matched artist name and the status of your confirmation.'
    >
      <FlatPanel>
        <p className='text-base font-semibold text-primary-token'>
          The Extraordinarily Long Named Collective of the Northern Lights
        </p>
      </FlatPanel>
    </StepFrame>
  ),
};

/** Offline: the panel reports an unreachable service instead of content. */
export const OfflineDiscoveryUnavailable: Story = {
  render: () => (
    <StepFrame title='Review DSP matches'>
      <InfoBox presentation='inline' variant='error'>
        We could not reach music services. Check your connection and refresh.
      </InfoBox>
    </StepFrame>
  ),
};

/** Rtl: the sidebar mirrors its step list under a right-to-left document. */
export const RtlSidebar: Story = {
  args: { currentStep: 'spotify' },
  decorators: [
    function RtlSidebarDecorator(Story) {
      return (
        <div dir='rtl' lang='ar' className='w-64'>
          <Story />
          <Button className='mt-4' size='sm' variant='secondary'>
            تابع
          </Button>
        </div>
      );
    },
  ],
};

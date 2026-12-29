import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  OnboardingStepFrame,
  OnboardingStepHeading,
} from './OnboardingStepFrame';

const meta = {
  title: 'Features/Onboarding/OnboardingStepFrame',
  component: OnboardingStepFrame,
  parameters: {
    layout: 'fullscreen',
    chromatic: { viewports: [390, 1440] },
  },
  args: {
    children: (
      <OnboardingStepHeading
        title='Who are you?'
        detail='The name on your music'
      />
    ),
  },
} satisfies Meta<typeof OnboardingStepFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Before the account menu is ready, only the bare mark shows. */
export const PartialWithoutMenu: Story = { args: { trailing: undefined } };

export const LongContent: Story = {
  args: {
    children: (
      <OnboardingStepHeading
        title='Is this you?'
        detail='The Extraordinarily Long Named Orchestra of Lindqvist and Sons, 12 releases since 2019'
      />
    ),
  },
};

export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

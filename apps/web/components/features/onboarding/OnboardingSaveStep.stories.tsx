import { savePreview } from './onboardingChatHelpers';
import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import { OnboardingSaveStep } from './OnboardingSaveStep';
import { OnboardingStepFrame } from './OnboardingStepFrame';

const meta = {
  title: 'Features/Onboarding/OnboardingSaveStep',
  component: OnboardingSaveStep,
  parameters: { layout: 'fullscreen', chromatic: { viewports: [390, 1440] } },
  args: {
    flowId: 'story-nora',
    accessKind: 'claim',
    editAddress: fn(),
    preview: {
      artist: {
        id: 'nora',
        username: 'noravale',
        displayName: 'Nora Vale',
        avatarUrl: null,
        isVerified: false,
        bio: null,
      },
      releases: [],
    },
  },
  decorators: [
    Story => (
      <OnboardingStepFrame>
        <Story />
      </OnboardingStepFrame>
    ),
  ],
} satisfies Meta<typeof OnboardingSaveStep>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Save your page' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Continue with email' })
    ).toBeEnabled();
  },
};

export const EmptyEmail: Story = {
  args: { flowId: 'story-email' },
  beforeEach() {
    const key = 'save-page:story-email:noravale';
    sessionStorage.setItem(key, JSON.stringify({ step: 'email' }));
    return () => sessionStorage.removeItem(key);
  },
};

export const Loading: Story = { args: { handoff: 'pending' } };
export const Offline: Story = {
  args: { handoff: 'error' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Try Again' })
    ).toBeEnabled();
  },
};
export const ErrorSaving: Story = {
  args: { handoff: 'no-op' },
};
export const PermissionDenied: Story = {
  args: { canSignIn: false },
};
export const PartialProfile: Story = {
  args: { preview: savePreview('noravale', null, '') },
};
export const LongContent: Story = {
  args: {
    preview: savePreview(
      'noravaleandthemidnightsignals',
      null,
      'Nora Vale and the Midnight Signals'
    ),
  },
};
export const RtlLongName: Story = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

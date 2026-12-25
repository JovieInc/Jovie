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

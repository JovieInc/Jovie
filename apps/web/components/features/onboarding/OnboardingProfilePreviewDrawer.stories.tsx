import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OnboardingShell } from './OnboardingShell';
import { IdentityPreviewKeepsDraft } from './OnboardingShell.stories';

/** Render the drawer through its actual trigger and shell-owned disclosure. */
const meta = {
  title: 'Features/Onboarding/OnboardingProfilePreviewDrawer',
  component: OnboardingShell,
  decorators: [
    Story => (
      <div className='flex h-dvh flex-col'>
        <Story />
      </div>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  args: { sessionLabel: 'profile-preview', isSignedIn: false },
} satisfies Meta<typeof OnboardingShell>;

export default meta;
export const IdentityOpenedFromChat: StoryObj<typeof meta> = {
  ...IdentityPreviewKeepsDraft,
};

import '@/styles/system-b-app.css';
import type { Meta } from '@storybook/nextjs-vite';
import { OnboardingProfilePreviewDrawer } from './OnboardingProfilePreviewDrawer';
import { OnboardingShell } from './OnboardingShell';
import shell, { IdentityPreviewKeepsDraft } from './OnboardingShell.stories';

/** Render the drawer through its actual trigger and shell-owned disclosure. */
const meta = {
  title: 'Features/Onboarding/OnboardingProfilePreviewDrawer',
  component: OnboardingProfilePreviewDrawer,
  render: () => (
    <OnboardingShell
      sessionLabel='profile-preview'
      {...IdentityPreviewKeepsDraft.args}
    />
  ),
  decorators: shell.decorators,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof OnboardingProfilePreviewDrawer>;

export default meta;
export const IdentityOpenedFromChat = {
  ...IdentityPreviewKeepsDraft,
};

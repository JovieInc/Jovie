import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect } from 'react';
import { playOpenProfileDrawer } from '@/tests/fixtures/onboarding-profile-preview';
import { OnboardingProfilePreviewDrawer } from './OnboardingProfilePreviewDrawer';
import { LongArtistName, RtlArtist } from './OnboardingProfileRail.stories';
import { OnboardingShell } from './OnboardingShell';
import shell, { IdentityPreviewKeepsDraft } from './OnboardingShell.stories';
import { useOnboardingProfilePreviewControls } from './onboarding-profile-preview';
import type { OnboardingProfileBuilderState } from './onboardingProfileRailState';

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

const openState: StoryObj<{ state: OnboardingProfileBuilderState }> = {
  render: function OpenDrawer({ state }) {
    const controls = useOnboardingProfilePreviewControls();
    const { open } = controls;
    useEffect(() => {
      open();
    }, [open]);
    return <OnboardingProfilePreviewDrawer controls={controls} state={state} />;
  },
  play: playOpenProfileDrawer,
};
export const LongContent = {
  ...openState,
  args: { state: LongArtistName.args!.state! },
};
export const RtlOverflow = {
  ...openState,
  args: { state: RtlArtist.args!.state! },
  beforeEach: () => {
    const root = document.documentElement;
    const previous = root.dir;
    root.dir = 'rtl';
    return () => {
      root.dir = previous;
    };
  },
};

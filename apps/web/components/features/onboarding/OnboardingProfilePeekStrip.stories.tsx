import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  playOfflineIdentityPreview,
  playPendingProfilePreview,
} from '@/tests/fixtures/onboarding-profile-preview';
import { OnboardingProfilePeekStrip } from './OnboardingProfilePeekStrip';
import { OnboardingShell } from './OnboardingShell';
import { OfflineClaimFailed } from './OnboardingShell.states.stories';
import { IdentityPreviewKeepsDraft } from './OnboardingShell.stories';
import {
  OnboardingProfilePreviewContext,
  useOnboardingProfilePreviewControls,
} from './onboarding-profile-preview';
import {
  EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  type OnboardingProfileBuilderState,
} from './onboardingProfileRailState';

const PREVIEW_STATE: OnboardingProfileBuilderState = {
  ...EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  artistConfirmed: true,
  handle: 'testartist',
  artist: {
    id: 'a1',
    name: 'Test Artist',
    url: 'https://open.spotify.com/artist/a1',
    imageUrl:
      'https://i.scdn.co/image/ab6761610000e5eb000000000000000000000001',
  },
};

const meta = {
  title: 'Features/Onboarding/OnboardingProfilePeekStrip',
  component: OnboardingProfilePeekStrip,
  parameters: {
    layout: 'centered',
    chromatic: { viewports: [390] },
  },
  decorators: [
    (Story, { parameters }) =>
      parameters.fullRouteFrame ? (
        <Story />
      ) : (
        <div className='system-b-onboarding-frame w-90 bg-(--app-shell-content-surface) p-4 text-primary-token'>
          <Story />
        </div>
      ),
  ],
} satisfies Meta<typeof OnboardingProfilePeekStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithDraftIdentity: Story = {
  args: { state: PREVIEW_STATE },
};

export const Empty: Story = {
  args: { state: EMPTY_ONBOARDING_PROFILE_BUILDER_STATE },
};

export const OpenIdentityPreviewFromChat: StoryObj<typeof OnboardingShell> = {
  ...IdentityPreviewKeepsDraft,
  args: { ...IdentityPreviewKeepsDraft.args, sessionLabel: 'peek-story' },
  render: args => (
    <div className='flex h-dvh flex-col'>
      <OnboardingShell {...args} />
    </div>
  ),
  parameters: {
    ...IdentityPreviewKeepsDraft.parameters,
    fullRouteFrame: true,
    layout: 'fullscreen',
  },
};

/** A real open request before the lazy drawer's ready handshake. */
export const LoadingPreview: Story = {
  args: WithDraftIdentity.args,
  render: function PendingPreview(args) {
    const controls = useOnboardingProfilePreviewControls();
    return (
      <OnboardingProfilePreviewContext.Provider value={controls}>
        <OnboardingProfilePeekStrip {...args} />
      </OnboardingProfilePreviewContext.Provider>
    );
  },
  play: playPendingProfilePreview,
};

/** Claim transport is offline; cached identity and draft remain usable. */
export const OfflineCachedIdentity: StoryObj<typeof OnboardingShell> = {
  ...OpenIdentityPreviewFromChat,
  ...OfflineClaimFailed,
  args: { ...OpenIdentityPreviewFromChat.args, ...OfflineClaimFailed.args },
  play: playOfflineIdentityPreview,
};

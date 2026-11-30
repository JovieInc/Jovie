import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { OnboardingProfilePeekStrip } from './OnboardingProfilePeekStrip';
import { OnboardingShell } from './OnboardingShell';
import { IdentityPreviewKeepsDraft } from './OnboardingShell.stories';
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

export const OpenIdentityPreviewFromChat: Story = {
  args: { state: PREVIEW_STATE },
  render: () => (
    <div className='flex h-dvh flex-col'>
      <OnboardingShell
        {...IdentityPreviewKeepsDraft.args}
        sessionLabel='peek-story'
      />
    </div>
  ),
  parameters: {
    fullRouteFrame: true,
    layout: 'fullscreen',
    viewport: { defaultViewport: 'mobile1' },
  },
  play: async ({ canvasElement }) => {
    const trigger = await within(canvasElement).findByRole('button', {
      name: 'Open Profile Preview',
    });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const drawer = await within(canvasElement.ownerDocument.body).findByTestId(
      'onboarding-mobile-profile-preview'
    );
    await expect(
      within(drawer).getByTestId('onboarding-profile-rail-inline')
    ).toBeVisible();
  },
};

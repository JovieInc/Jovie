import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import {
  STORY_PREVIEW,
  STORY_PREVIEW_LONG_NAME,
  STORY_PREVIEW_NO_PHOTO,
} from '@/components/organisms/billing/upgrade-story-fixtures';
import { OnboardingLiveStep } from './OnboardingLiveStep';

const meta = {
  title: 'Features/Onboarding/OnboardingLiveStep',
  component: OnboardingLiveStep,
  parameters: {
    layout: 'fullscreen',
    chromatic: { viewports: [390, 1440] },
  },
  args: {
    preview: STORY_PREVIEW,
    live: true,
    doneHref: '/app/chat',
  },
} satisfies Meta<typeof OnboardingLiveStep>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  loaders: [
    async () => {
      await import('@/features/profile/ProfileSurfacePreview');
      return {};
    },
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Your page is live' })
    ).toBeVisible();
    const page = await canvas.findByTestId('onboarding-live-page');
    await expect(
      STORY_PREVIEW.releases.some(release =>
        page.textContent?.includes(release.title)
      )
    ).toBe(true);
  },
};

/** Private until we confirm who they are, so it never says live. */
export const PermissionPending: Story = { args: { live: false } };

export const EmptyReleases: Story = {
  args: { preview: { ...STORY_PREVIEW, releases: [] } },
};

export const PartialNoPhoto: Story = {
  args: { preview: STORY_PREVIEW_NO_PHOTO },
};

export const LongContent: Story = {
  args: {
    preview: {
      ...STORY_PREVIEW_LONG_NAME,
      artist: {
        ...STORY_PREVIEW_LONG_NAME.artist,
        username: 'theextraordinarilylongnamedorc',
      },
    },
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

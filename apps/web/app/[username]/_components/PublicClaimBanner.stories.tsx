import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PublicClaimBanner } from './PublicClaimBanner';

const meta: Meta<typeof PublicClaimBanner> = {
  title: 'Profile/PublicClaimBanner',
  component: PublicClaimBanner,
  parameters: { layout: 'fullscreen' },
  args: {
    profileHandle: 'riverlane',
    displayName: 'River Lane',
    directClaimSupported: true,
    isClaimed: false,
    visitorState: 'organic_unclaimed',
    whyHref: '/claim/why?profile=riverlane',
  },
};
export default meta;
type Story = StoryObj<typeof PublicClaimBanner>;

export const Default: Story = {};
export const PartialNoSpotifyIdentity: Story = {
  args: { directClaimSupported: false, claimRequiresVerification: true },
};
export const LongContent: Story = {
  args: {
    profileHandle: 'theriverlaneorchestra',
    displayName: 'The River Lane Orchestra and the Harbour Lights Collective',
    whyHref: '/claim/why?profile=theriverlaneorchestra',
  },
};
export const RtlOverflow: Story = {
  args: { displayName: 'فرقة أنوار الميناء الموسيقية' },
  render: args => (
    <div dir='rtl' className='max-w-xs'>
      <PublicClaimBanner {...args} />
    </div>
  ),
};

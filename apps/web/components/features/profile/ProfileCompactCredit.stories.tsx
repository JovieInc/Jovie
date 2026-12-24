import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileCompactCredit } from './ProfileCompactCredit';

const meta: Meta<typeof ProfileCompactCredit> = {
  title: 'Profile/ProfileCompactCredit',
  component: ProfileCompactCredit,
  parameters: { layout: 'fullscreen' },
  args: { artistHandle: 'timwhite' },
  decorators: [
    Story => (
      <div className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
};

export default meta;

type Story = StoryObj<typeof ProfileCompactCredit>;

export const FreeProfile: Story = {};

export const ProofClaim: Story = {
  args: { proofClaimCta: { href: '/timwhite/claim', label: 'Claim yours' } },
};

export const BrandingRemoved: Story = {
  args: { hideJovieBranding: true },
};

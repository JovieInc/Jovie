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

export const EmptyBrandingRemoved: Story = {
  args: { hideJovieBranding: true },
};

export const LongContentClaimLabel: Story = {
  args: {
    proofClaimCta: {
      href: '/timwhite/claim',
      label: 'Claim your free artist profile today',
    },
  },
};

export const RtlProofClaim: Story = {
  args: { proofClaimCta: { href: '/timwhite/claim', label: 'Claim yours' } },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

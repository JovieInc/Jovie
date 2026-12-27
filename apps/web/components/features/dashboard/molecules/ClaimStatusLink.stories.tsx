import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ClaimStatusLink } from './ClaimStatusLink';

const meta = {
  title: 'Features/Dashboard/Molecules/ClaimStatusLink',
  component: ClaimStatusLink,
  parameters: { layout: 'padded' },
  decorators: [
    Story => (
      <div className='w-[280px]'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ClaimStatusLink>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ProofNeeded: Story = { args: { stage: 'proof_needed' } };
export const BeingChecked: Story = {
  args: { stage: 'being_checked', sentAt: new Date().toISOString() },
};
export const MoreProofNeeded: Story = { args: { stage: 'more_proof_needed' } };
export const NotConfirmed: Story = { args: { stage: 'not_confirmed' } };
export const LongContentNarrow: Story = {
  args: { stage: 'not_confirmed' },
  decorators: [
    Story => (
      <div className='w-40'>
        <Story />
      </div>
    ),
  ],
};
export const Rtl: Story = {
  args: { stage: 'not_confirmed' },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
export const Confirmed: Story = {
  args: { stage: 'approved', handle: 'mid', profileId: 'example' },
};
export const Late: Story = {
  args: { stage: 'being_checked', sentAt: '2020-01-01T00:00:00Z' },
};

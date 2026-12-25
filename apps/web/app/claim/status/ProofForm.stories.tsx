import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { USERNAME_MAX_LENGTH } from '@/lib/validation/username-core';
import { ProofForm } from './ProofForm';

const meta = {
  title: 'Claim/ProofForm',
  component: ProofForm,
  parameters: { layout: 'padded' },
  args: {
    handle: 'neonharbor',
    code: 'jovie-verify-7KQ2M9XA',
    expiresAt: new Date('2027-01-07T08:00:00.000Z'),
    sendProofAction: async () => undefined,
  },
} satisfies Meta<typeof ProofForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const LongContentHandle: Story = {
  args: { handle: 'n'.repeat(USERNAME_MAX_LENGTH) },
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

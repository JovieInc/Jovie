import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReferralStartApply } from './ReferralStartApply';

const meta = {
  title: 'Growth/ReferralStartApply',
  component: ReferralStartApply,
  parameters: { layout: 'centered' },
  args: { isSignedIn: true },
} satisfies Meta<typeof ReferralStartApply>;

export default meta;

export const SignedIn: StoryObj<typeof ReferralStartApply> = {};

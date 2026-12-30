import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReferralStartApply } from './ReferralStartApply';

const meta = {
  title: 'Growth/ReferralStartApply',
  component: ReferralStartApply,
  parameters: { layout: 'centered' },
  args: { isSignedIn: true },
} satisfies Meta<typeof ReferralStartApply>;

export default meta;

export const SignedIn: StoryObj<typeof ReferralStartApply> = {
  parameters: {
    nextjs: {
      navigation: {
        query: { ref: 'artist-code' },
      },
    },
  },
};

/** No ?ref= — nothing to apply (null render). */
export const EmptySignedOut: StoryObj<typeof ReferralStartApply> = {
  args: { isSignedIn: false },
};

/** Signed in with ref; fetch errors are silent (null render). */
export const ErrorSilent: StoryObj<typeof ReferralStartApply> = {
  args: { isSignedIn: true },
  parameters: {
    nextjs: {
      navigation: {
        query: { ref: 'artist-code' },
      },
    },
  },
};

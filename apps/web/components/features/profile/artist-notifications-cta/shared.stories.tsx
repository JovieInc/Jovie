import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  profilePrimaryPillClassName,
  SubscriptionDesktopErrorIndicator,
  SubscriptionFeedbackRail,
  SubscriptionFormSkeleton,
  SubscriptionOtpResendAction,
  SubscriptionPearlComposer,
  SubscriptionPendingConfirmation,
  SubscriptionSuccess,
} from './shared';

const meta: Meta<typeof SubscriptionPearlComposer> = {
  title: 'Profile/SubscriptionPearlComposer',
  component: SubscriptionPearlComposer,
  parameters: {
    layout: 'centered',
  },
};

export default meta;

export const Composer: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div className='w-80 space-y-3'>
      <SubscriptionPearlComposer
        action={
          <button
            type='button'
            className={profilePrimaryPillClassName}
            disabled
          >
            Save
          </button>
        }
      >
        <span>First name</span>
      </SubscriptionPearlComposer>
      <SubscriptionOtpResendAction
        resendCooldownEnd={0}
        isResending={false}
        onResend={() => undefined}
      />
    </div>
  ),
};

/** Loading placeholder shown while checking subscription status. */
export const Loading: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div className='w-80'>
      <SubscriptionFormSkeleton />
    </div>
  ),
};

/** Empty composer shell with no message and no side action. */
export const Empty: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div className='w-80'>
      <SubscriptionFeedbackRail />
    </div>
  ),
};

/** Desktop error tooltip — the `-error` token, not raw red-* (JOV-6773). */
export const ErrorDesktopIndicator: StoryObj<typeof SubscriptionPearlComposer> =
  {
    render: () => (
      <div className='flex h-16 items-center'>
        <SubscriptionDesktopErrorIndicator error='Enter a valid email' />
      </div>
    ),
  };

/** Success with only email channel filled — sparse face. */
export const Partial: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div className='w-80'>
      <SubscriptionSuccess
        artistName='Ada'
        subscribedChannels={{ email: true, sms: false }}
      />
    </div>
  ),
};

/** Long pending confirmation copy in a narrow frame. */
export const LongContent: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div className='w-56'>
      <SubscriptionPendingConfirmation />
      <SubscriptionFeedbackRail message='We sent a six-digit code to an extremely-long-subscriber-address@example.museum so you can finish turning on notifications from this artist.' />
    </div>
  ),
};

/** Offline / retry face while waiting to resend. */
export const Offline: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div className='w-80 space-y-3'>
      <SubscriptionFeedbackRail message='You are offline. Reconnect to resend the code.' />
      <SubscriptionOtpResendAction
        resendCooldownEnd={Date.now() + 30_000}
        isResending={false}
        onResend={() => undefined}
      />
    </div>
  ),
};

/** Restricted / locked resend while a send is in flight. */
export const PermissionDenied: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div className='w-80 space-y-3'>
      <SubscriptionFeedbackRail message='Notifications are locked for this demo profile.' />
      <SubscriptionOtpResendAction
        resendCooldownEnd={0}
        isResending
        onResend={() => undefined}
      />
    </div>
  ),
};

/** RTL overflow frame for the pending confirmation copy. */
export const Rtl: StoryObj<typeof SubscriptionPearlComposer> = {
  render: () => (
    <div dir='rtl' className='w-64'>
      <SubscriptionPendingConfirmation />
    </div>
  ),
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import { COUNTRY_OPTIONS } from '@/features/profile/notifications';
import { ProfileMobileNotificationsFlow } from './ProfileMobileNotificationsFlow';

const meta: Meta<typeof ProfileMobileNotificationsFlow> = {
  title: 'Profile/ProfileMobileNotificationsFlow',
  component: ProfileMobileNotificationsFlow,
  parameters: {
    layout: 'fullscreen',
    // `disabled` belongs to the internal preference row, driven by saving state.
    jovie: { uncoveredProps: ['disabled'] },
  },
  args: {
    open: true,
    presentation: 'inline',
    artistName: 'Tim White',
    channel: 'email',
    country: COUNTRY_OPTIONS[0],
    step: 'email',
    emailInput: '',
    phoneInput: '',
    otpCode: '',
    nameInput: '',
    birthdayInput: '',
    error: null,
    isSubmitting: false,
    isNameSaving: false,
    isBirthdaySaving: false,
    isPreferencesSaving: false,
    birthdayHintShown: false,
    resendCooldownEnd: 0,
    isResending: false,
    isCountryOpen: false,
    contentPrefs: {
      newMusic: true,
      tourDates: true,
      merch: false,
      general: true,
    },
    onClose: fn(),
    onBack: fn(),
    onChannelChange: fn(),
    onCountryOpenChange: fn(),
    onCountrySelect: fn(),
    onEmailChange: fn(),
    onPhoneChange: fn(),
    onEmailSubmit: fn(),
    onOtpChange: fn(),
    onOtpComplete: fn(),
    onOtpSubmit: fn(),
    onResendOtp: fn(),
    onNameChange: fn(),
    onNameSubmit: fn(),
    onBirthdayChange: fn(),
    onBirthdaySubmit: fn(),
    onTogglePref: fn(),
    onPreferencesSubmit: fn(),
  },
  decorators: [
    Story => (
      <div className='dark min-h-screen max-w-md bg-base text-primary-token'>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof ProfileMobileNotificationsFlow>;

// Open stories set html[data-profile-flow-open] so the consent card yields
// for the duration of the flow (JOV-3209). Closed leaves the card in place.
export const Email: Story = {};

export const EmailOnly: Story = {
  args: { smsEnabled: false, channel: 'sms' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Email Address')).toBeVisible();
    await expect(canvas.queryByText('Switch to SMS')).not.toBeInTheDocument();
    await expect(
      canvas.queryByLabelText('Phone Number')
    ).not.toBeInTheDocument();
  },
};

export const Closed: Story = {
  args: { open: false },
};

export const Preferences: Story = {
  args: { step: 'preferences', canEditPreferences: true },
};

export const Done: Story = {
  args: { step: 'done' },
};

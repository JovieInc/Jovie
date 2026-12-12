import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { COUNTRY_OPTIONS } from '@/features/profile/notifications';
import { ProfileMobileNotificationsFlow } from './ProfileMobileNotificationsFlow';

const baseArgs = {
  open: true,
  presentation: 'inline' as const,
  artistName: 'Tim White',
  channel: 'email' as const,
  country: COUNTRY_OPTIONS[0],
  step: 'email' as const,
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
};

const meta: Meta<typeof ProfileMobileNotificationsFlow> = {
  title: 'Profile/ProfileMobileNotificationsFlow/States',
  component: ProfileMobileNotificationsFlow,
  parameters: { layout: 'fullscreen' },
  args: baseArgs,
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

/** Empty: the artist publishes nothing, so the preference step has no toggles. */
export const EmptyNoContent: Story = {
  args: {
    step: 'preferences',
    contentPrefs: {
      newMusic: false,
      tourDates: false,
      merch: false,
      general: false,
    },
  },
};

/** Error: the submit failed and the flow shows the message inline. */
export const ErrorSubmit: Story = {
  args: { error: 'That email could not be saved. Try again.' },
};

/** Partial: only some content types are published. */
export const PartialContentTypes: Story = {
  args: {
    step: 'preferences',
    contentPrefs: {
      newMusic: true,
      tourDates: false,
      merch: false,
      general: false,
    },
  },
};

/** Long content: a long artist name in the flow heading. */
export const LongContentArtistName: Story = {
  args: {
    artistName:
      'The Extraordinarily Long Named Collective of the Northern Lights',
  },
};

/** Offline: the submit never reaches the server and the flow reports it. */
export const OfflineSubmitFailed: Story = {
  args: {
    error:
      'We could not reach the server. Check your connection and try again.',
  },
};

/** Permission denied: the viewer cannot edit preferences, so toggles are read-only. */
export const PermissionDeniedReadOnlyPreferences: Story = {
  args: { step: 'preferences', canEditPreferences: false },
};

/** Rtl: the flow mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: { artistName: 'تيم وايت', presentation: 'inline' },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};

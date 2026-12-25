import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileInlineNotificationsCTA } from '@/components/features/profile/artist-notifications-cta/ProfileInlineNotificationsCTA';
import type { ProfileNotificationsContextValue } from '@/components/organisms/profile-shell/types';
import type { Artist } from '@/types/db';

const mockUseProfileNotifications = vi.fn();
const mockUseSubscriptionForm = vi.fn();
const mockUseUserSafe = vi.fn();
const mockUpdateSubscriberNameMutation = vi.fn();
const mockUpdateSubscriberBirthdayMutation = vi.fn();
const mockUpdateContentPreferencesMutation = vi.fn();
const { mockGetCaptureDismissalStatus } = vi.hoisted(() => ({
  mockGetCaptureDismissalStatus: vi.fn(),
}));

vi.mock('motion/react', async () => {
  await import('react');

  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    motion: {
      div: ({
        children,
        ...props
      }: React.HTMLAttributes<HTMLDivElement> & {
        readonly children: React.ReactNode;
      }) => <div {...props}>{children}</div>,
    },
    useReducedMotion: () => true,
  };
});

vi.mock('@/hooks/useClerkSafe', () => ({
  useUserSafe: (...args: unknown[]) => mockUseUserSafe(...args),
}));

vi.mock('@/lib/analytics', () => ({
  track: vi.fn(),
}));

vi.mock('@/lib/profile/capture-dismissal-client', () => ({
  getCaptureDismissalStatus: (...args: unknown[]) =>
    mockGetCaptureDismissalStatus(...args),
  handleCaptureDismissalResponse: vi.fn().mockResolvedValue(undefined),
}));

vi.mock(
  '@/components/organisms/profile-shell/ProfileNotificationsContext',
  () => ({
    useProfileNotifications: (...args: unknown[]) =>
      mockUseProfileNotifications(...args),
  })
);

vi.mock(
  '@/features/profile/artist-notifications-cta/useSubscriptionForm',
  () => ({
    useSubscriptionForm: (...args: unknown[]) =>
      mockUseSubscriptionForm(...args),
  })
);

const startJoin = vi.fn();
vi.mock('@/lib/queries/useCreateSmsIntentMutation', () => ({
  useCreateSmsIntentMutation: () => ({
    mutate: startJoin,
    data: { intent_id: 'verified-join' },
  }),
  useSmsIntentStatusQuery: () => ({ data: { status: 'confirmed' } }),
}));
vi.mock('@/lib/queries/useNotificationStatusQuery', () => ({
  useUpdateContentPreferencesMutation: () =>
    mockUpdateContentPreferencesMutation(),
  useUpdateSubscriberBirthdayMutation: () =>
    mockUpdateSubscriberBirthdayMutation(),
  useUpdateSubscriberNameMutation: () => mockUpdateSubscriberNameMutation(),
}));

function makeArtist(overrides: Partial<Artist> = {}): Artist {
  return {
    id: 'artist-1',
    owner_user_id: 'owner-1',
    handle: 'testartist',
    spotify_id: 'spotify-1',
    name: 'Test Artist',
    published: true,
    is_verified: false,
    is_featured: false,
    marketing_opt_out: false,
    created_at: new Date().toISOString(),
    settings: null,
    theme: null,
    ...overrides,
  } as Artist;
}

function buildProfileNotifications(
  overrides: Partial<ProfileNotificationsContextValue> = {}
): ProfileNotificationsContextValue {
  return {
    state: 'idle',
    setState: vi.fn(),
    hydrationStatus: 'done',
    hasStoredContacts: false,
    notificationsEnabled: true,
    channel: 'email',
    setChannel: vi.fn(),
    subscribedChannels: {},
    setSubscribedChannels: vi.fn(),
    subscriptionDetails: {},
    setSubscriptionDetails: vi.fn(),
    contentPreferences: {
      newMusic: true,
      tourDates: true,
      merch: true,
      general: true,
    },
    artistEmail: {
      optedIn: false,
      pendingProvider: false,
      visibleToArtist: false,
    },
    openSubscription: vi.fn(),
    registerInputFocus: vi.fn(),
    smsEnabled: false,
    ...overrides,
  };
}

function buildFormState(overrides: Record<string, unknown> = {}) {
  return {
    emailInput: '',
    error: null,
    otpCode: '',
    isSubmitting: false,
    resendCooldownEnd: 0,
    isResending: false,
    handleChannelChange: vi.fn(),
    handleEmailChange: vi.fn(),
    handleOtpChange: vi.fn(),
    handleSubscribe: vi.fn().mockResolvedValue('error'),
    handleVerifyOtp: vi.fn().mockResolvedValue('error'),
    handleResendOtp: vi.fn().mockResolvedValue(true),
    notificationsState: 'idle',
    notificationsEnabled: true,
    subscribedChannels: {},
    openSubscription: vi.fn(),
    hydrationStatus: 'done',
    ...overrides,
  };
}

describe('ProfileInlineNotificationsCTA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';

    mockUseUserSafe.mockReturnValue({ user: null });
    mockGetCaptureDismissalStatus.mockReset();
    mockGetCaptureDismissalStatus.mockResolvedValue(null);
    mockUseProfileNotifications.mockReturnValue(buildProfileNotifications());
    mockUseSubscriptionForm.mockReturnValue(buildFormState());
    mockUpdateSubscriberNameMutation.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue(undefined),
    });
    mockUpdateSubscriberBirthdayMutation.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue(undefined),
    });
    mockUpdateContentPreferencesMutation.mockReturnValue({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the canonical 28px CTA with a 44px target and accessible name', () => {
    render(<ProfileInlineNotificationsCTA artist={makeArtist()} />);

    const trigger = screen.getByRole('button', { name: 'Get alerts' });
    expect(trigger).toHaveClass('h-auto', 'min-h-7');
    expect(trigger).toHaveClass(
      'before:h-full',
      'before:min-h-11',
      'before:min-w-11'
    );
    for (const fixedHeight of ['h-7', 'h-11', 'h-11!', 'h-12']) {
      expect(trigger).not.toHaveClass(fixedHeight);
    }
  });

  it('opens the shared full-screen flow from the trigger', async () => {
    const formState = buildFormState();
    mockUseSubscriptionForm.mockReturnValue(formState);

    render(<ProfileInlineNotificationsCTA artist={makeArtist()} />);

    fireEvent.click(screen.getByRole('button', { name: /get alerts/i }));

    expect(formState.handleChannelChange).toHaveBeenCalledWith('email');
    expect(formState.openSubscription).toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Get updates')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-email-input')).toBeInTheDocument();
    expect(screen.queryByText('Optional')).not.toBeInTheDocument();
  }, 10_000);

  it('prompts for email immediately for an unsubscribed fan', async () => {
    mockUseSubscriptionForm.mockReturnValue(buildFormState());

    render(<ProfileInlineNotificationsCTA artist={makeArtist()} />);

    fireEvent.click(screen.getByRole('button', { name: /get alerts/i }));

    expect(await screen.findByText('Get updates')).toBeInTheDocument();
  });

  it('closes immediately when dismissal persistence is rate-limited', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal('fetch', fetchMock);

    render(<ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/profile/capture-dismissal',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('stays closed when dismissal persistence rejects offline', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);

    const view = render(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    view.rerender(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps local dismissal monotonic when a stale status read resolves', async () => {
    let resolveStatus!: (value: null) => void;
    mockGetCaptureDismissalStatus.mockReturnValue(
      new Promise<null>(resolve => {
        resolveStatus = resolve;
      })
    );
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    render(<ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(mockGetCaptureDismissalStatus).toHaveBeenCalledWith('artist-1');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));

    await act(async () => {
      resolveStatus(null);
      await Promise.resolve();
    });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /get alerts/i })
    ).not.toBeInTheDocument();
  });

  it('does not carry local suppression to a different artist', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const view = render(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    let resolveNextArtistStatus!: (value: null) => void;
    mockGetCaptureDismissalStatus.mockReturnValueOnce(
      new Promise<null>(resolve => {
        resolveNextArtistStatus = resolve;
      })
    );
    view.rerender(
      <ProfileInlineNotificationsCTA
        availableContent={['newMusic', 'tourDates', 'merch']}
        artist={makeArtist({ id: 'artist-2', name: 'Second Artist' })}
        autoOpen
      />
    );

    expect(
      screen.getByRole('button', { name: /get alerts/i })
    ).toBeInTheDocument();

    await act(async () => {
      resolveNextArtistStatus(null);
      await Promise.resolve();
    });
  });

  it('routes subscribed users into manage mode when a handler is provided', () => {
    const onManageNotifications = vi.fn();

    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        notificationsState: 'success',
        subscribedChannels: { email: true },
      })
    );

    render(
      <ProfileInlineNotificationsCTA
        availableContent={['newMusic', 'tourDates', 'merch']}
        artist={makeArtist()}
        onManageNotifications={onManageNotifications}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /manage alerts/i }));

    expect(onManageNotifications).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId('profile-mobile-notifications-flow')
    ).not.toBeInTheDocument();
  });

  it('renders the split Jovie vs artist alerts screen for inline manage mode', async () => {
    mockUseProfileNotifications.mockReturnValue(
      buildProfileNotifications({
        subscriptionDetails: { email: 'fan@test.com' },
        artistEmail: {
          optedIn: true,
          pendingProvider: true,
          visibleToArtist: false,
        },
      })
    );
    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        notificationsState: 'success',
        subscribedChannels: { email: true },
      })
    );

    render(
      <ProfileInlineNotificationsCTA
        availableContent={['newMusic', 'tourDates', 'merch']}
        artist={makeArtist()}
        presentation='inline'
      />
    );

    expect(await screen.findByText('Alerts')).toBeInTheDocument();
    expect(screen.getByText('Sent from Jovie')).toBeInTheDocument();
    expect(screen.getByText('Optional')).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: /share my email with/i })
    ).toBeChecked();
  });

  it('switches inline auto-open flow into manage mode after subscribed status hydrates', async () => {
    mockUseProfileNotifications.mockReturnValue(buildProfileNotifications());
    mockUseSubscriptionForm.mockReturnValue(buildFormState());

    const view = render(
      <ProfileInlineNotificationsCTA
        availableContent={['newMusic', 'tourDates', 'merch']}
        artist={makeArtist()}
        presentation='inline'
      />
    );

    expect(await screen.findByText('Get updates')).toBeInTheDocument();

    mockUseProfileNotifications.mockReturnValue(
      buildProfileNotifications({
        subscriptionDetails: { email: 'fan@test.com' },
        artistEmail: {
          optedIn: true,
          pendingProvider: false,
          visibleToArtist: true,
        },
      })
    );
    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        notificationsState: 'success',
        subscribedChannels: { email: true },
      })
    );

    view.rerender(
      <ProfileInlineNotificationsCTA
        availableContent={['newMusic', 'tourDates', 'merch']}
        artist={makeArtist()}
        presentation='inline'
      />
    );

    expect(await screen.findByText('Alerts')).toBeInTheDocument();
  });

  it('switches overlay auto-open flow into manage mode after subscribed status hydrates', async () => {
    mockUseProfileNotifications.mockReturnValue(buildProfileNotifications());
    mockUseSubscriptionForm.mockReturnValue(buildFormState());

    const view = render(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    expect(await screen.findByText('Get updates')).toBeInTheDocument();

    mockUseProfileNotifications.mockReturnValue(
      buildProfileNotifications({
        subscriptionDetails: { email: 'fan@test.com' },
        artistEmail: {
          optedIn: true,
          pendingProvider: false,
          visibleToArtist: true,
        },
      })
    );
    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        notificationsState: 'success',
        subscribedChannels: { email: true },
      })
    );

    view.rerender(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    expect(await screen.findByText('Alerts')).toBeInTheDocument();
  });

  it('submits a completed OTP after the email submit settles', async () => {
    const handleSubscribe = vi.fn().mockResolvedValue('pending_confirmation');
    const handleVerifyOtp = vi.fn().mockResolvedValue('subscribed');
    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        emailInput: 'fan@test.com',
        handleSubscribe,
        handleVerifyOtp,
      })
    );

    const view = render(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Enter the code')).toBeInTheDocument();

    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        emailInput: 'fan@test.com',
        otpCode: '123456',
        isSubmitting: true,
        handleSubscribe,
        handleVerifyOtp,
      })
    );
    view.rerender(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    expect(handleVerifyOtp).not.toHaveBeenCalled();

    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        emailInput: 'fan@test.com',
        otpCode: '123456',
        isSubmitting: false,
        handleSubscribe,
        handleVerifyOtp,
      })
    );
    view.rerender(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    await waitFor(() => {
      expect(handleVerifyOtp).toHaveBeenCalledTimes(1);
    });
  });

  it('does not retry a failed OTP auto-submit for the same code', async () => {
    const handleSubscribe = vi.fn().mockResolvedValue('pending_confirmation');
    const handleVerifyOtp = vi.fn().mockResolvedValue('error');
    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        emailInput: 'fan@test.com',
        handleSubscribe,
        handleVerifyOtp,
      })
    );

    const view = render(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Enter the code')).toBeInTheDocument();

    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        emailInput: 'fan@test.com',
        otpCode: '123456',
        handleSubscribe,
        handleVerifyOtp,
      })
    );
    view.rerender(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    await waitFor(() => {
      expect(handleVerifyOtp).toHaveBeenCalledTimes(1);
    });

    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        emailInput: 'fan@test.com',
        otpCode: '123456',
        isSubmitting: true,
        handleSubscribe,
        handleVerifyOtp,
      })
    );
    view.rerender(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        emailInput: 'fan@test.com',
        otpCode: '123456',
        handleSubscribe,
        handleVerifyOtp,
      })
    );
    view.rerender(
      <ProfileInlineNotificationsCTA artist={makeArtist()} autoOpen />
    );

    expect(handleVerifyOtp).toHaveBeenCalledTimes(1);
  });

  it('shares only the number on an explicit switch and confirmed JOIN', async () => {
    const mutateAsync = vi.fn().mockResolvedValue(undefined);
    mockUpdateContentPreferencesMutation.mockReturnValue({
      isPending: false,
      mutateAsync,
    });
    mockUseProfileNotifications.mockReturnValue(
      buildProfileNotifications({
        subscriptionDetails: { sms: '+12025550123' },
      })
    );
    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        notificationsState: 'success',
        subscribedChannels: { sms: true },
      })
    );
    render(
      <ProfileInlineNotificationsCTA
        artist={makeArtist()}
        presentation='inline'
      />
    );
    const toggle = await screen.findByRole('switch', {
      name: /share my number with/i,
    });
    expect(toggle).not.toBeChecked();
    expect(
      screen.getByText('They can see it, text or call you directly.')
    ).toBeVisible();
    fireEvent.click(toggle);
    expect(startJoin).toHaveBeenCalledWith({ artistId: 'artist-1' });
    fireEvent.click(screen.getByRole('button', { name: /save & finish/i }));
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          artistPhoneOptIn: true,
          artistEmailOptIn: undefined,
          smsIntentId: 'verified-join',
        })
      )
    );
  });

  it('submits Jovie preferences and artist email consent together', async () => {
    const mutateAsync = vi.fn().mockResolvedValue(undefined);
    mockUpdateContentPreferencesMutation.mockReturnValue({
      isPending: false,
      mutateAsync,
    });
    mockUseProfileNotifications.mockReturnValue(
      buildProfileNotifications({
        subscriptionDetails: { email: 'fan@test.com' },
        contentPreferences: {
          newMusic: false,
          tourDates: true,
          merch: false,
          general: true,
        },
      })
    );
    mockUseSubscriptionForm.mockReturnValue(
      buildFormState({
        notificationsState: 'success',
        subscribedChannels: { email: true },
      })
    );

    render(
      <ProfileInlineNotificationsCTA
        availableContent={['newMusic', 'tourDates', 'merch']}
        artist={makeArtist({
          settings: { notifications: { artistEmailReady: false } },
        })}
        presentation='inline'
      />
    );

    await screen.findByText('Alerts');

    fireEvent.click(
      screen.getByRole('switch', { name: /share my email with/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /save & finish/i }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith({
        artistId: 'artist-1',
        email: 'fan@test.com',
        phone: undefined,
        preferences: {
          newMusic: false,
          tourDates: true,
          merch: false,
        },
        artistEmailOptIn: true,
      });
    });
  });
});

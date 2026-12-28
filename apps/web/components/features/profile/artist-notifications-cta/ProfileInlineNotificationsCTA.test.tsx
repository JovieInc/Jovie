import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileNotificationsContext } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { DEMO_PROFILE_ID } from '@/lib/demo-personas';
import { forgetSignup } from '@/lib/notifications/fan-confirmation-client';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  PROFILE_STORY_ARTIST,
  PROFILE_STORY_NOTIFICATIONS,
} from '../profile-story-fixture';
import { SubscriptionConfirmedBanner } from '../SubscriptionConfirmedBanner';
import { ProfileInlineNotificationsCTA } from './ProfileInlineNotificationsCTA';

const submit = vi.fn();
vi.mock('@/lib/queries/useNotificationStatusQuery', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/queries/useNotificationStatusQuery')
  >()),
  useSubscribeNotificationsMutation: () => ({ mutateAsync: submit }),
}));

describe('ProfileInlineNotificationsCTA accessibility', () => {
  afterEach(() => forgetSignup(DEMO_PROFILE_ID));

  it('keeps the sheet open and keeps the receipt on the artist page for link signups', async () => {
    const user = userEvent.setup();
    submit.mockResolvedValue({
      pendingConfirmation: true,
      success: true,
      requiresOtp: false,
      emailDispatched: true,
    });
    const artist = {
      ...PROFILE_STORY_ARTIST,
      name: 'Ivo Lindqvist',
      handle: 'ivo',
      image_url: undefined,
      id: DEMO_PROFILE_ID,
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProfileNotificationsContext.Provider
          value={PROFILE_STORY_NOTIFICATIONS}
        >
          <SubscriptionConfirmedBanner artistId={artist.id} />
          <ProfileInlineNotificationsCTA artist={artist} />
        </ProfileNotificationsContext.Provider>
      </QueryClientProvider>
    );
    await user.click(screen.getByRole('button', { name: 'Get Alerts' }));
    await user.type(await screen.findByRole('textbox'), 'fan@example.com');
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Get Alerts',
      })
    );
    expect(await screen.findByText('Check your email')).toBeVisible();
    expect(screen.getByRole('dialog')).toHaveTextContent('fan@example.com');
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ openKind: 'sheet' })
    );
  });

  it('counts a song page sign-up as one and manages alerts on the artist page', async () => {
    const user = userEvent.setup();
    submit.mockResolvedValue({ pendingConfirmation: false, success: true });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProfileNotificationsContext.Provider
          value={PROFILE_STORY_NOTIFICATIONS}
        >
          <ProfileInlineNotificationsCTA
            artist={{ ...PROFILE_STORY_ARTIST, handle: 'ivo' }}
            presentation='drawer'
            source='release_page'
            autoOpen
          />
        </ProfileNotificationsContext.Provider>
      </QueryClientProvider>
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'nora@example.com');
    await user.click(
      within(dialog).getByRole('button', { name: 'Get Alerts' })
    );
    expect(submit).toHaveBeenLastCalledWith(
      expect.objectContaining({ openKind: 'release' })
    );
    // A song page has no manage view of its own.
    expect(
      await screen.findByRole('link', { name: 'Manage alerts' })
    ).toHaveAttribute('href', '/ivo?mode=subscribe');
  });

  it('opens the named subscription dialog from the keyboard and restores focus on escape', async () => {
    const user = userEvent.setup();
    const artist = {
      ...PROFILE_STORY_ARTIST,
      name: 'Ivo Lindqvist',
      handle: 'ivo',
      image_url: undefined,
      id: DEMO_PROFILE_ID,
    };
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ProfileNotificationsContext.Provider
          value={PROFILE_STORY_NOTIFICATIONS}
        >
          <ProfileInlineNotificationsCTA artist={artist} />
        </ProfileNotificationsContext.Provider>
      </QueryClientProvider>
    );

    const trigger = screen.getByRole('button', { name: 'Get Alerts' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    await expectNoA11yViolations(container);
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', {
      name: `Get ${artist.name} alerts`,
    });
    expect(dialog).not.toHaveTextContent(/Switch to SMS|automated texts/i);
    await expectNoA11yViolations(dialog);
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(dialog).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('opens the release-page drawer presentation as a floating sheet', async () => {
    const user = userEvent.setup();
    const artist = {
      ...PROFILE_STORY_ARTIST,
      name: 'Ivo Lindqvist',
      handle: 'ivo',
      image_url: undefined,
      id: DEMO_PROFILE_ID,
      theme: {
        profileAccent: {
          version: 1 as const,
          primaryHex: '#dc4522',
          sourceUrl: 'https://example.invalid/cover.jpg',
        },
      },
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProfileNotificationsContext.Provider
          value={PROFILE_STORY_NOTIFICATIONS}
        >
          <ProfileInlineNotificationsCTA
            artist={artist}
            presentation='drawer'
            flowCopy='join-list'
          />
        </ProfileNotificationsContext.Provider>
      </QueryClientProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Join the list' }));

    const dialog = await screen.findByRole('dialog', { name: 'Join the list' });
    expect(dialog).toBeVisible();
    expect(
      screen
        .getByTestId('profile-mobile-notifications-flow')
        .style.getPropertyValue('--mobile-flow-accent')
    ).toBe('');
    expect(dialog).toHaveAccessibleDescription(`Join ${artist.name}’s list.`);
    await expectNoA11yViolations(dialog);
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ProfileNotificationsContext } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import {
  PROFILE_STORY_ARTIST,
  PROFILE_STORY_NOTIFICATIONS,
} from '@/features/profile/profile-story-fixture';
import { DEMO_PROFILE_ID } from '@/lib/demo-personas';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PreSaveActions } from './PreSaveActions';

function renderReleaseSignup() {
  const artist = { ...PROFILE_STORY_ARTIST, id: DEMO_PROFILE_ID };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProfileNotificationsContext.Provider value={PROFILE_STORY_NOTIFICATIONS}>
        <PreSaveActions
          releaseDate={new Date('2030-01-04T00:00:00.000Z')}
          artistData={artist}
        />
      </ProfileNotificationsContext.Provider>
    </QueryClientProvider>
  );
  return artist;
}

describe('release page sign-up', () => {
  it('opens in the floating rounded drawer, not a full-screen overlay', async () => {
    const user = userEvent.setup();
    const artist = renderReleaseSignup();

    const trigger = screen.getByRole('button', { name: 'Get alerts' });
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: 'Join the list' });
    const drawer = screen.getByTestId('profile-mobile-notifications-drawer');
    expect(drawer).toBe(dialog);
    expect(drawer).toHaveClass('profile-drawer-floating');
    expect(
      within(drawer).getByTestId('profile-mobile-notifications-flow')
    ).toHaveAttribute('data-shell-variant', 'floating-drawer');
    expect(within(drawer).getByTestId('mobile-email-input')).toBeVisible();
    expect(drawer).toHaveAccessibleDescription(`Join ${artist.name}’s list.`);
    await expectNoA11yViolations(drawer);
  });

  it('promises no later email while sending is off', async () => {
    const user = userEvent.setup();
    renderReleaseSignup();

    await user.click(screen.getByRole('button', { name: 'Get alerts' }));
    const drawer = await screen.findByTestId(
      'profile-mobile-notifications-drawer'
    );

    expect(drawer.textContent).not.toMatch(
      /release day|when it(?:’|')?s out|when it launches|new music|get updates/i
    );
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    renderReleaseSignup();

    const trigger = screen.getByRole('button', { name: 'Get alerts' });
    await user.click(trigger);
    await screen.findByRole('dialog', { name: 'Join the list' });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Join the list' })
      ).not.toBeInTheDocument();
    });
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

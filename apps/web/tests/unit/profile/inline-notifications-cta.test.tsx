import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProfileNotificationsContext } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { ProfileInlineNotificationsCTA } from '@/features/profile/artist-notifications-cta/ProfileInlineNotificationsCTA';
import {
  PROFILE_STORY_ARTIST,
  PROFILE_STORY_NOTIFICATIONS,
} from '@/features/profile/profile-story-fixture';
import { forgetSignup } from '@/lib/notifications/fan-confirmation-client';

const submit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/useNotificationStatusQuery', () => ({
  useSubscribeNotificationsMutation: () => ({
    mutateAsync: submit,
    isPending: false,
  }),
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
const artist = {
  ...PROFILE_STORY_ARTIST,
  name: 'Ivo Lindqvist',
  handle: 'ivo',
  image_url: undefined,
};
function mount() {
  render(
    <ProfileNotificationsContext.Provider
      value={{
        ...PROFILE_STORY_NOTIFICATIONS,
        smsEnabled: true,
        channel: 'sms',
      }}
    >
      <ProfileInlineNotificationsCTA artist={artist} presentation='inline' />
    </ProfileNotificationsContext.Provider>
  );
}
function send() {
  fireEvent.change(screen.getByLabelText('Your email'), {
    target: { value: 'nora@example.com' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Get Alerts' }));
}
beforeEach(() => {
  submit.mockReset();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  forgetSignup(artist.id);
  sessionStorage.clear();
});
it('joins with one email even for SMS-enabled artists, waits for dispatch and lets the fan edit', async () => {
  mount();
  expect(screen.getAllByRole('textbox')).toHaveLength(1);
  expect(
    screen.getByText(
      'Ivo Lindqvist can see that you joined, but not your email unless you share it. Unsubscribe anytime.'
    )
  ).toBeVisible();
  const pending = Promise.withResolvers<unknown>();
  submit.mockReturnValue(pending.promise);
  send();
  send();
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({ channel: 'email', email: 'nora@example.com' })
  );
  expect(screen.queryByText('Check your email')).toBeNull();
  await act(async () =>
    pending.resolve({
      success: true,
      pendingConfirmation: true,
      emailDispatched: true,
    })
  );
  expect(screen.getByText('Check your email')).toBeVisible();
  expect(screen.getByText(/nora@example.com/)).toBeVisible();
  expect(
    screen.queryByText(/birthday|your name|code|topics|sms|tour dates/i)
  ).toBeNull();
  expect(screen.getByText('Send Again')).toBeDisabled();
  act(() => vi.advanceTimersByTime(30000));
  await act(async () => {
    fireEvent.click(screen.getByText('Send Again'));
  });
  expect(submit).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText(/Change it/));
  expect(screen.getByLabelText('Your email')).toHaveValue('nora@example.com');
});
it.each(['offline', 'undelivered'])(
  'offers resend without claiming success when %s',
  async reason => {
    if (reason === 'offline') submit.mockRejectedValue(new Error('offline'));
    else
      submit.mockResolvedValue({
        success: true,
        pendingConfirmation: true,
        emailDispatched: false,
      });
    mount();
    await act(async () => send());
    expect(screen.getByText('We couldn’t send the email')).toBeVisible();
    expect(screen.queryByText(/Check your email|Alerts are on/)).toBeNull();
    const retry = screen.getByRole('button', { name: 'Send Again' });
    expect(retry).toBeEnabled();
    submit.mockResolvedValueOnce({
      success: true,
      pendingConfirmation: true,
      emailDispatched: true,
    });
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(submit).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Check your email')).toBeVisible();
    expect(screen.getByText('Send Again')).toBeDisabled();
  }
);
it('keeps validation in place and accepts autofill', () => {
  mount();
  fireEvent.click(screen.getByText('Get Alerts'));
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveAttribute('autocomplete', 'email');
  expect(submit).not.toHaveBeenCalled();
});

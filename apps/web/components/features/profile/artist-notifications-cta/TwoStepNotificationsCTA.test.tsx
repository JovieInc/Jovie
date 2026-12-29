import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ProfileNotificationsContext } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  PROFILE_STORY_ARTIST,
  PROFILE_STORY_NOTIFICATIONS,
} from '../profile-story-fixture';
import { TwoStepNotificationsCTA } from './TwoStepNotificationsCTA';

vi.mock('@/lib/queries/useNotificationStatusQuery', () => ({
  useSubscribeNotificationsMutation: () => ({ mutateAsync: vi.fn() }),
}));
const artist = {
  ...PROFILE_STORY_ARTIST,
  name: 'Ivo Lindqvist',
  handle: 'ivo',
  image_url: undefined,
};
it('opens a single email form and retains focus across parent renders', async () => {
  const tree = () => (
    <ProfileNotificationsContext.Provider value={PROFILE_STORY_NOTIFICATIONS}>
      <TwoStepNotificationsCTA artist={artist} />
    </ProfileNotificationsContext.Provider>
  );
  const { rerender } = render(tree());
  expect(screen.queryByTestId('mobile-email-input')).toBeNull();
  fireEvent.click(screen.getByText('Get Alerts'));
  const field = screen.getByTestId('mobile-email-input');
  field.focus();
  fireEvent.change(field, { target: { value: 'nora@example.com' } });
  rerender(tree());
  expect(field).toHaveFocus();
  expect(field).toHaveValue('nora@example.com');
  expect(
    screen.getAllByTestId('profile-mobile-notifications-flow')
  ).toHaveLength(1);
  await expectNoA11yViolations(document.body);
  fireEvent.click(screen.getByLabelText('Close'));
  expect(screen.queryByTestId('mobile-email-input')).toBeNull();
});
it('starts expanded with only one action', async () => {
  const { container } = render(
    <ProfileNotificationsContext.Provider value={PROFILE_STORY_NOTIFICATIONS}>
      <TwoStepNotificationsCTA artist={artist} startExpanded />
    </ProfileNotificationsContext.Provider>
  );
  expect(screen.getByRole('textbox')).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Get Alerts' })).toHaveLength(1);
  await expectNoA11yViolations(container);
});

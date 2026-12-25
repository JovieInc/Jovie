import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import SettingsAccountPage from './page';

const signOut = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useJovieAuth', () => ({ useAuthSafe: () => ({ signOut }) }));
vi.mock('@/features/dashboard/organisms/useSettingsContext', () => ({
  useSettingsContext: () => ({ isGrowth: false }),
}));
vi.mock('@/features/dashboard/organisms/account-settings', () => ({
  AccountSettingsSection: () => <div>Preferences</div>,
}));
vi.mock('@/components/features/dashboard/NavigationDestinationReady', () => ({
  NavigationDestinationReady: () => null,
}));
it('returns to Profile and ends phone settings with Sign Out to home', async () => {
  const user = userEvent.setup();
  render(<SettingsAccountPage />);
  expect(screen.getByRole('link', { name: 'Back To Profile' })).toHaveAttribute(
    'href',
    APP_ROUTES.PRESENCE
  );
  const button = screen.getByRole('button', { name: 'Sign Out' });
  expect(screen.getByText('Preferences').nextElementSibling).toContainElement(
    button
  );
  await user.click(button);
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirectUrl: '/' });
});

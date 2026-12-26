import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SettingsSectionSwitcher } from './SettingsSectionSwitcher';

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/settings/connectors',
}));
vi.mock('@/components/organisms/SettingsSidebarNav', () => ({
  useSettingsGroups: () => [
    {
      label: 'Personal',
      items: [
        { id: 'account', name: 'Account', href: '/app/settings/account' },
        {
          id: 'connectors',
          name: 'Connections',
          href: '/app/settings/connectors',
        },
      ],
    },
  ],
}));

it('marks the active link by route even when the heading has a different name', async () => {
  const user = userEvent.setup();
  render(<SettingsSectionSwitcher title='Integrations' />);
  await user.tab();
  expect(screen.getByRole('button', { name: 'Integrations' })).toHaveFocus();
  await user.keyboard('{Enter}');
  const current = await screen.findByRole('menuitem', { name: 'Connections' });
  expect(current).toHaveAttribute('aria-current', 'page');
  expect(current).toHaveAttribute('href', '/app/settings/connectors');
  expect(screen.getByRole('menuitem', { name: 'Account' })).not.toHaveAttribute(
    'aria-current'
  );
});

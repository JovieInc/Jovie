import { Button } from '@jovie/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AccountMenuSheet } from './AccountMenuSheet';

it('keeps sign out available when disclosure links open, without keyboard hints', async () => {
  const user = userEvent.setup();
  const signOut = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <AccountMenuSheet
      trigger={<Button>Account</Button>}
      open
      onOpenChange={onOpenChange}
      items={[
        {
          type: 'submenu',
          id: 'help',
          label: 'Help',
          items: [
            {
              type: 'action',
              id: 'feedback',
              label: 'Send feedback',
              onClick: vi.fn(),
            },
          ],
        },
        {
          type: 'action',
          id: 'sign-out',
          label: 'Sign out',
          onClick: signOut,
          trailing: <kbd>Q</kbd>,
        },
      ]}
    />
  );
  const sheet = screen.getByRole('dialog', { name: 'Account' });
  expect(sheet).toHaveAttribute('data-side', 'bottom');
  expect(sheet.querySelector('kbd')).toBeNull();
  await user.click(within(sheet).getByText('Help'));
  expect(
    within(sheet).getByRole('button', { name: 'Send feedback' })
  ).toBeVisible();
  await expectNoA11yViolations(sheet);
  await user.click(within(sheet).getByRole('button', { name: 'Sign out' }));
  expect(signOut).toHaveBeenCalledOnce();
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

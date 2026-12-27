import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AlertsDialog } from './AlertsDialog';

it('keeps one named dialog during transitions and yields the consent card until close', async () => {
  const onClose = vi.fn();
  const panel = (title: string) => (
    <AlertsDialog title={title} description='Jovie Alerts' onClose={onClose}>
      nora@example.com
    </AlertsDialog>
  );
  const { rerender, unmount } = render(panel('Get Ivo Lindqvist alerts'));
  const dialog = screen.getByRole('dialog', {
    name: 'Get Ivo Lindqvist alerts',
  });
  expect(document.documentElement.dataset.profileFlowOpen).toBe('true');
  rerender(panel('Check your email'));
  expect(screen.getByRole('dialog', { name: 'Check your email' })).toBe(dialog);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  await expectNoA11yViolations(dialog);
  unmount();
  expect(document.documentElement.dataset.profileFlowOpen).toBeUndefined();
});

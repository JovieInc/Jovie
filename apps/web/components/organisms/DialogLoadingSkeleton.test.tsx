import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DialogLoadingSkeleton } from './DialogLoadingSkeleton';

describe('DialogLoadingSkeleton', () => {
  it('reserves the dialog space while loading with no axe violations', async () => {
    render(<DialogLoadingSkeleton open onClose={vi.fn()} rows={3} size='lg' />);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(await screen.findByTestId('dialog-loading-search')).toBeVisible();
    await expectNoA11yViolations(dialog);
  });

  it('renders no result rows when nothing is expected', async () => {
    render(<DialogLoadingSkeleton open onClose={vi.fn()} rows={0} />);
    const dialog = await screen.findByRole('dialog');
    expect(
      dialog.querySelectorAll(
        '[data-testid="dialog-loading-results"] > div > div'
      )
    ).toHaveLength(0);
  });
});

describe('DialogLoadingSkeleton dismissal', () => {
  it('closes on Escape through the dialog shell', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<DialogLoadingSkeleton open onClose={onClose} />);

    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});

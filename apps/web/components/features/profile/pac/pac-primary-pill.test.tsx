import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PrimaryPill } from './pac-primary-pill';

describe('PrimaryPill', () => {
  it('runs its action on click and stays axe-clean', async () => {
    const onClick = vi.fn();
    const { container } = render(
      <PrimaryPill onClick={onClick}>Send a tip</PrimaryPill>
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Send a tip' }));

    expect(onClick).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('renders the card shape as a link when given an internal href', async () => {
    const { container } = render(
      <PrimaryPill href='/timwhite' shape='card' ariaLabel='Open profile'>
        Open
      </PrimaryPill>
    );

    expect(screen.getByRole('link', { name: 'Open profile' })).toHaveAttribute(
      'href',
      '/timwhite'
    );
    await expectNoA11yViolations(container);
  });

  it('disables the action while a request is in flight', () => {
    render(<PrimaryPill disabled>Send a tip</PrimaryPill>);

    expect(screen.getByRole('button', { name: 'Send a tip' })).toBeDisabled();
  });
});

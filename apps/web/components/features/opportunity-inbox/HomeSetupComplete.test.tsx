import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomeSetupComplete } from './HomeSetupComplete';

describe('HomeSetupComplete', () => {
  it('leads with one primary action and keeps setup out of the way', async () => {
    const { container } = render(<HomeSetupComplete />);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Plan Your Next Release' })
    ).toBeVisible();
    expect(container.querySelectorAll('h1')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveAttribute(
      'href',
      '/app/chat'
    );
    const completedWork = screen.getByRole('link', {
      name: 'View Completed Work',
    });
    expect(completedWork).toHaveAttribute('href', '/app?view=done');
    expect(completedWork).toHaveAttribute('data-variant', 'link');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('says nothing about finished setup', () => {
    render(<HomeSetupComplete />);

    expect(screen.queryByText(/setup complete/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /— Complete/ })
    ).not.toBeInTheDocument();
  });

  it('reaches the primary action first from the keyboard', async () => {
    const user = userEvent.setup();
    render(<HomeSetupComplete />);

    await user.tab();
    expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole('link', { name: 'View Completed Work' })
    ).toHaveFocus();
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const { signOutMock } = vi.hoisted(() => ({ signOutMock: vi.fn() }));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ signOut: signOutMock }),
}));

import { WaitlistOutcomeView } from './WaitlistOutcomeView';

describe('WaitlistOutcomeView states', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('checks the saved address in place and offers sign out without promising mail', async () => {
    const { container } = render(
      <WaitlistOutcomeView
        outcome='pending'
        email='artist@example.com'
        reservedHandle='miravale'
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Your address is saved' })
    ).toBeVisible();
    expect(screen.getByText('jov.ie/miravale')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Check Again' })).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.textContent).not.toMatch(/email|draft|live|receipt/i);
    await userEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(signOutMock).toHaveBeenCalledWith({ redirectUrl: APP_ROUTES.HOME });
    await expectNoA11yViolations(container);
  });

  it('keeps the saved address and offers only support for a restricted account', async () => {
    const { container } = render(
      <WaitlistOutcomeView
        outcome='pending'
        reservedHandle='miravale'
        recheckAdmission={false}
      />
    );
    expect(screen.getByText('jov.ie/miravale')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Contact Support' })
    ).toHaveAttribute('href', APP_ROUTES.SUPPORT);
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.textContent).not.toMatch(/paused|straight in/i);
    await expectNoA11yViolations(container);
  });

  it('sends an accepted request to setup', async () => {
    const { container } = render(<WaitlistOutcomeView outcome='accepted' />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'You Have Access' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Continue Setup' })
    ).toHaveAttribute('href', APP_ROUTES.START);
    expect(screen.queryByTestId('waitlist-next-steps')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it.each(['save_failed', 'receipt_unavailable', 'rate_limited'] as const)(
    'offers a real retry for %s while keeping sign-out secondary',
    async outcome => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      const { container } = render(
        <WaitlistOutcomeView outcome={outcome} onRetry={onRetry} />
      );

      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(onRetry).toHaveBeenCalledOnce();
      expect(screen.queryByTestId('waitlist-next-steps')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Sign out' }));
      expect(signOutMock).toHaveBeenCalledWith({
        redirectUrl: APP_ROUTES.HOME,
      });
      await expectNoA11yViolations(container);
    }
  );

  it.each(['save_failed', 'receipt_unavailable', 'rate_limited'] as const)(
    'offers setup recovery for %s when no retry callback exists',
    outcome => {
      render(<WaitlistOutcomeView outcome={outcome} />);

      expect(
        screen.getByRole('link', { name: 'Review Setup' })
      ).toHaveAttribute('href', APP_ROUTES.START);
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      expect(screen.queryByTestId('waitlist-next-steps')).toBeNull();
    }
  );

  it('supports a long contact email in a right-to-left page', async () => {
    const email = 'booking.and.management.team@example-records-group.com';
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <WaitlistOutcomeView outcome='waitlisted_capacity_full' email={email} />
      </div>
    );

    expect(container.textContent).not.toContain(email);
    await expectNoA11yViolations(container);
  });

  it('tells an artist held by a full day when to come back, in their own time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const now = new Date(2026, 11, 24, 9, 0);
    vi.setSystemTime(now);
    try {
      const { container, rerender } = render(
        <WaitlistOutcomeView
          outcome='pending'
          email='artist@example.com'
          recheckAdmission={false}
          placesOpenAt={new Date(2026, 11, 24, 16, 0).toISOString()}
        />
      );
      expect(screen.getByRole('button', { name: 'Check Again' })).toBeVisible();
      expect(screen.queryByRole('link')).toBeNull();
      expect(screen.getByText(/^Today’s spots are taken\./)).toBeVisible();
      expect(screen.getByTestId('waitlist-next-steps')).toHaveTextContent(
        /More open today at 4:00.PM/
      );
      expect(container.textContent).not.toMatch(/We’ll email/);

      rerender(
        <WaitlistOutcomeView
          outcome='pending'
          placesOpenAt={new Date(2026, 11, 25, 1, 0).toISOString()}
        />
      );
      expect(screen.getByTestId('waitlist-next-steps')).toHaveTextContent(
        /More open tomorrow at 1:00.AM/
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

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

  it('shows the saved request, notification address, and a way to review it', async () => {
    const { container } = render(
      <WaitlistOutcomeView outcome='pending' email='artist@example.com' />
    );

    expect(
      screen.getByRole('heading', { level: 1, name: "You're on the waitlist." })
    ).toBeInTheDocument();
    expect(screen.getByTestId('waitlist-next-steps')).toHaveTextContent(
      'We’ll email artist@example.com.'
    );
    expect(
      screen.getByRole('link', { name: 'Review Your Request' })
    ).toHaveAttribute('href', APP_ROUTES.START);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('distinguishes a reserved address from a published profile without promising a date', () => {
    const { container } = render(
      <WaitlistOutcomeView
        outcome='pending'
        email='artist@example.com'
        reservedHandle='coolartist'
      />
    );

    expect(screen.getByText('jov.ie/coolartist')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Review Your Draft' })
    ).toHaveAttribute('href', APP_ROUTES.START);
    expect(screen.getByText(/saved as a draft.*isn’t live yet/)).toBeVisible();
    expect(container.textContent).not.toMatch(
      /is yours|few days|usually|instant/
    );
  });

  it('gives a truthful next action when no contact email is known', async () => {
    const { container } = render(<WaitlistOutcomeView outcome='pending' />);

    expect(screen.getByTestId('waitlist-next-steps')).toHaveTextContent(
      'Return here to check your access.'
    );
    expect(container.textContent).not.toMatch(/email|jov\.ie\//);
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

    expect(screen.getByTestId('waitlist-next-steps')).toHaveTextContent(email);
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
          placesOpenAt={new Date(2026, 11, 24, 16, 0).toISOString()}
        />
      );
      expect(screen.getByText(/^Today’s spots are taken\./)).toBeVisible();
      expect(screen.getByTestId('waitlist-next-steps')).toHaveTextContent(
        /More spots open today at 4:00.PM\. Come back then and we’ll check again\./
      );
      expect(container.textContent).not.toMatch(/We’ll email/);

      rerender(
        <WaitlistOutcomeView
          outcome='pending'
          placesOpenAt={new Date(2026, 11, 25, 1, 0).toISOString()}
        />
      );
      expect(screen.getByTestId('waitlist-next-steps')).toHaveTextContent(
        /More spots open tomorrow at 1:00.AM/
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

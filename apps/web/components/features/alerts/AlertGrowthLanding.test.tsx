import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canStartFanSms } from '@/lib/notifications/capture-validation';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { Artist } from '@/types/db';
import { AlertGrowthLanding } from './AlertGrowthLanding';

const observeClient = vi.fn();
const mutateAsync = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/queries/useNotificationStatusQuery', () => ({
  useSubscribeNotificationsMutation: () => {
    observeClient(useQueryClient());
    return { mutateAsync };
  },
}));

const artist = {
  id: 'artist-1',
  handle: 'artisthandle',
  name: 'Mock Artist',
} as Artist;

beforeEach(() => {
  mutateAsync.mockReset();
  observeClient.mockClear();
});

describe('AlertGrowthLanding', () => {
  it('preserves an existing query client for the subscription mutation', () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <AlertGrowthLanding artist={artist} />
      </QueryClientProvider>
    );
    expect(observeClient.mock.lastCall?.[0]).toBe(client);
  });

  it.each([
    [false, true, 'US'],
    [true, false, 'CA'],
    [true, true, 'GB'],
  ] as const)(
    'offers only email: pro=%s ready=%s country=%s',
    (pro, ready, country) => {
      const { container } = render(
        <AlertGrowthLanding
          artist={artist}
          smsEnabled={canStartFanSms(pro, ready, country)}
        />
      );
      expect(screen.getByLabelText('Email address')).toBeVisible();
      expect(screen.queryByLabelText('Mobile number')).toBeNull();
      expect(container).not.toHaveTextContent(/Text Me|Text or email|SMS/i);
    }
  );

  const smsEnabled = canStartFanSms(true, true, 'US');
  it('starts on the text channel with a labelled phone field and stays axe-clean', async () => {
    const { container } = render(
      <AlertGrowthLanding smsEnabled={smsEnabled} artist={artist} />
    );
    expect(screen.getByLabelText('Mobile number')).toHaveAttribute(
      'type',
      'tel'
    );
    expect(screen.getByRole('button', { name: 'Text Me' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      screen.getByRole('link', { name: 'Back To Mock Artist' })
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Join The List.' })
    ).toBeVisible();
    // Nothing sends a release, show or merch message yet, so this page may
    // only offer the list itself.
    expect(container).not.toHaveTextContent(
      /the moment|presale|new music|merch/i
    );
    expect(container).not.toHaveTextContent(/\bdrops?\b/i);
    await expectNoA11yViolations(container);
  });

  it('keeps typed input and focus across a rerender and blur', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <AlertGrowthLanding smsEnabled={smsEnabled} artist={artist} />
    );
    const phone = screen.getByLabelText('Mobile number');
    await user.type(phone, '5555551234');
    rerender(
      <AlertGrowthLanding smsEnabled={smsEnabled} artist={{ ...artist }} />
    );
    expect(screen.getByLabelText('Mobile number')).toHaveValue('5555551234');
    expect(screen.getByLabelText('Mobile number')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('Mobile number')).toHaveValue('5555551234');
    await user.click(screen.getByRole('button', { name: 'Email Me' }));
    const email = screen.getByLabelText('Email address');
    await user.type(email, 'fan@example.com');
    rerender(
      <AlertGrowthLanding smsEnabled={smsEnabled} artist={{ ...artist }} />
    );
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'fan@example.com'
    );
  });

  it('rejects an invalid phone number with an alert and does not submit', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AlertGrowthLanding smsEnabled={smsEnabled} artist={artist} />
    );
    await user.type(screen.getByLabelText('Mobile number'), '123');
    await user.click(screen.getByRole('button', { name: 'Get alerts' }));
    expect(screen.getByTestId('alerts-landing-error')).toHaveTextContent(
      'Please enter a valid US phone number.'
    );
    const phone = screen.getByLabelText('Mobile number');
    const error = screen.getByRole('alert');
    expect(phone).toHaveFocus();
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(phone.getAttribute('aria-describedby')?.split(' ')).toContain(
      error.id
    );
    expect(mutateAsync).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('subscribes by text and shows the confirmation prompt', async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue({ pendingConfirmation: true });
    const { container } = render(
      <AlertGrowthLanding smsEnabled={smsEnabled} artist={artist} />
    );
    await user.type(screen.getByLabelText('Mobile number'), '5555551234');
    await user.click(screen.getByRole('button', { name: 'Get alerts' }));
    expect(await screen.findByTestId('alerts-landing-pending')).toBeVisible();
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'sms', phone: '+15555551234' })
    );
    await expectNoA11yViolations(container);

    // It says where the text went, and a wrong number can be put right.
    expect(screen.getByTestId('alerts-landing-pending')).toHaveTextContent(
      '5551234'
    );
    await user.click(
      screen.getByRole('button', { name: 'Wrong number? Change it' })
    );
    expect(screen.getByLabelText('Mobile number')).toHaveDisplayValue(
      /5551234/
    );
  });

  it('subscribes by email and shows the success state', async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue({ pendingConfirmation: false });
    render(<AlertGrowthLanding smsEnabled={smsEnabled} artist={artist} />);
    await user.click(screen.getByRole('button', { name: 'Email Me' }));
    await user.type(screen.getByLabelText('Email address'), 'fan@example.com');
    await user.click(screen.getByRole('button', { name: 'Get alerts' }));
    expect(await screen.findByTestId('alerts-landing-success')).toBeVisible();
  });

  it('replaces the email form with the receipt instead of a code field', async () => {
    const user = userEvent.setup();
    mutateAsync.mockResolvedValue({
      pendingConfirmation: true,
      requiresOtp: false,
      emailDispatched: true,
    });
    render(<AlertGrowthLanding artist={{ ...artist, id: 'pending' }} />);
    expect(screen.queryByRole('button', { name: 'Text Me' })).toBeNull();
    await user.type(screen.getByLabelText('Email address'), 'fan@example.com');
    await user.click(screen.getByRole('button', { name: 'Get alerts' }));
    expect(await screen.findByText('Check your email')).toBeVisible();
    expect(screen.queryByText('You’re on the list')).toBeNull();
    expect(screen.queryByTestId('alerts-landing-success')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps the form and shows the error when the request fails offline', async () => {
    const user = userEvent.setup();
    mutateAsync.mockRejectedValue(new TypeError('Failed to fetch'));
    const { container } = render(
      <AlertGrowthLanding smsEnabled={smsEnabled} artist={artist} />
    );
    await user.type(screen.getByLabelText('Mobile number'), '5555551234');
    await user.click(screen.getByRole('button', { name: 'Get alerts' }));
    await waitFor(() =>
      expect(screen.getByTestId('alerts-landing-error')).toHaveTextContent(
        'Failed to fetch'
      )
    );
    expect(screen.getByLabelText('Mobile number')).toHaveValue('5555551234');
    await expectNoA11yViolations(container);
  });

  it('disables the form while the request is pending', async () => {
    const user = userEvent.setup();
    mutateAsync.mockReturnValue(new Promise(() => {}));
    render(<AlertGrowthLanding smsEnabled={smsEnabled} artist={artist} />);
    await user.type(screen.getByLabelText('Mobile number'), '5555551234');
    await user.click(screen.getByRole('button', { name: 'Get alerts' }));
    expect(
      await screen.findByRole('button', { name: 'Sending…' })
    ).toBeDisabled();
    expect(screen.getByLabelText('Mobile number')).toBeDisabled();
  });

  it('falls back to the handle and renders right-to-left names axe-clean', async () => {
    const { container, rerender } = render(
      <AlertGrowthLanding
        smsEnabled={smsEnabled}
        artist={{ ...artist, name: '' }}
      />
    );
    expect(
      screen.getByRole('link', { name: 'Back To artisthandle' })
    ).toBeVisible();
    rerender(
      <AlertGrowthLanding
        smsEnabled={smsEnabled}
        artist={{ ...artist, name: 'فرقة منتصف الليل' }}
      />
    );
    expect(screen.getByText('فرقة منتصف الليل')).toBeVisible();
    await expectNoA11yViolations(container);
  });
});

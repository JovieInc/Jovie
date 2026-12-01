import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PayView } from './PayView';

vi.mock('@/components/feedback', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

const profileId = '123e4567-e89b-12d3-a456-426614174000';
const props = {
  profileId,
  artistHandle: 'artist',
  venmoLink: 'https://venmo.com/artist',
};

describe('PayView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.localStorage.removeItem('jovie:pay:method');
  });

  it('shows the Pay dial with Venmo while Stripe checkout is unavailable', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ available: false }),
    });
    const { container } = render(<PayView {...props} />);
    expect(
      await screen.findByRole('button', { name: 'Continue with Venmo' })
    ).toBeInTheDocument();
    // Plain, specific hint: the amount to send, not an instruction to retype.
    expect(screen.getByText(/^Send \$\d+ in Venmo\.$/)).toBeInTheDocument();
    expect(
      screen.queryByText(/Enter the amount in Venmo/)
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('group', { name: 'Choose a payment method' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Apple Pay / Card')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps Venmo when the checkout lookup fails', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'Checkout temporarily unavailable' }),
    });
    const { container } = render(<PayView {...props} />);
    expect(
      await screen.findByRole('button', { name: 'Continue with Venmo' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Apple Pay / Card')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('says plainly when the lookup fails and the Venmo link is broken', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'));
    globalThis.fetch = fetchMock;
    const { container } = render(
      <PayView
        {...props}
        venmoLink='https://venmo-payments.example.net/artist'
      />
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(
      screen.getByText('Payments are not available for this artist yet.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('mounts the Pay dial immediately when Stripe capability is resolved server-side', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    render(
      <PayView {...props} initialStripeAvailable={false} surface='flat' />
    );
    expect(
      screen.getByRole('group', { name: 'Choose a payment method' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Continue with Venmo' })
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offers eligible Stripe checkout without creating a session on selection', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.startsWith('/api/tips/create-checkout?')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ available: true, profileId }),
        });
      }
      return Promise.resolve({
        ok: false,
        json: async () => ({ error: 'Checkout unavailable' }),
      });
    });
    globalThis.fetch = fetchMock;
    render(<PayView {...props} profileId={undefined} />);
    await screen.findByRole('option', { name: 'Venmo' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tips/create-checkout?handle=artist',
      expect.objectContaining({ cache: 'no-store' })
    );

    fireEvent.click(screen.getByRole('option', { name: 'Venmo' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(
      await screen.findByRole('option', { name: 'Apple Pay / Card' })
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pay $10 with Apple Pay / Card',
      })
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/tips/create-checkout',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          profileId,
          handle: 'artist',
          amountCents: 1000,
        }),
      })
    );
  });
});

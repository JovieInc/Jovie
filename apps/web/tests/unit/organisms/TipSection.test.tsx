import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaySection } from '@/components/organisms/PaySection';

const mockToast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
  message: vi.fn(),
  promise: vi.fn(),
  custom: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: mockToast,
  Toaster: () => null,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
}));

vi.mock('@/components/providers/ToastProvider', () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

describe('TipSection', () => {
  const mockOnStripePayment = vi.fn();
  const mockOnVenmoPayment = vi.fn();

  afterEach(() => {
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'open',
      vi.fn(() => ({}))
    );
  });

  it('leaves naming the recipient to its host instead of repeating it', () => {
    render(
      <PaySection
        handle='timwhite'
        venmoLink='https://venmo.com/timwhite'
        onVenmoPayment={mockOnVenmoPayment}
      />
    );

    expect(screen.queryByText('Pay timwhite')).toBeNull();
    expect(
      screen.queryByText('Choose an amount and a payment method')
    ).toBeNull();

    expect(screen.queryByText(/^Send \$\d+ in Venmo\.$/)).toBeNull();
    expect(screen.queryByText(/Enter the amount in Venmo/)).toBeNull();
  });

  it('starts Stripe checkout only after Pay and does not claim payment completed', async () => {
    mockOnStripePayment.mockResolvedValueOnce(undefined);

    render(
      <PaySection handle='artist123' onStripePayment={mockOnStripePayment} />
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Select $5 payment amount' })
    );
    expect(mockOnStripePayment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pay $5' }));

    await waitFor(() => {
      expect(mockOnStripePayment).toHaveBeenCalledWith(5);
      expect(mockToast.success).not.toHaveBeenCalled();
    });
  });

  it('shows error toast when Stripe payment fails', async () => {
    mockOnStripePayment.mockRejectedValueOnce(new Error('Payment failed'));

    render(
      <PaySection handle='artist123' onStripePayment={mockOnStripePayment} />
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Select $5 payment amount' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pay $5' }));

    await waitFor(() => {
      expect(mockOnStripePayment).toHaveBeenCalledWith(5);
      expect(mockToast.error).toHaveBeenCalledWith(
        'Payment failed. Please try again.',
        expect.objectContaining({ duration: 7000 })
      );
    });
  });

  it('shows both actions together and follows the custom amount without opening a picker', async () => {
    render(
      <PaySection
        handle='artist123'
        onStripePayment={mockOnStripePayment}
        venmoLink='https://venmo.com/user'
        onVenmoPayment={mockOnVenmoPayment}
      />
    );
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByText('Choose a payment method')).toBeNull();
    const card = screen.getByRole('button', { name: 'Pay $10' });
    const venmo = screen.getByRole('button', { name: 'Pay $10 with Venmo' });
    expect(card.querySelector('svg')).toBeNull();
    expect(card).toHaveClass('h-12', 'bg-(--profile-pearl-primary-bg)');
    expect(venmo).toHaveClass('h-12', 'bg-on-media/10');
    expect(card.parentElement).toHaveClass('gap-2');
    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    expect(card).toBeDisabled();
    expect(venmo).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom Amount' }), {
      target: { value: '12.50' },
    });
    expect(venmo).toHaveTextContent('Pay $12.50 with Venmo');
    expect(card).toHaveTextContent('Pay $12.50');
    expect(mockOnStripePayment).not.toHaveBeenCalled();
    expect(mockOnVenmoPayment).not.toHaveBeenCalled();
    fireEvent.click(card);
    await waitFor(() => expect(card).toBeEnabled());
    expect(mockOnStripePayment).toHaveBeenCalledWith(12.5);
    expect(mockOnVenmoPayment).not.toHaveBeenCalled();
  });

  it('marks the card action on devices that offer Apple Pay', () => {
    vi.stubGlobal('ApplePaySession', { canMakePayments: () => true });
    render(
      <PaySection
        handle='artist123'
        onStripePayment={mockOnStripePayment}
        venmoLink='https://venmo.com/user'
      />
    );
    expect(
      screen.getByRole('button', { name: 'Pay $10' }).querySelector('svg')
    ).toBeInTheDocument();
    expect(
      screen
        .getByRole('button', { name: 'Pay $10 with Venmo' })
        .querySelector('svg')
    ).toBeNull();
  });

  it('calls onVenmoPayment only after Pay is pressed with the chosen amount', async () => {
    const handle = 'artist123';
    const venmoBaseLink = 'https://venmo.com/user';

    render(
      <PaySection
        handle={handle}
        onStripePayment={mockOnStripePayment}
        venmoLink={venmoBaseLink}
        onVenmoPayment={mockOnVenmoPayment}
      />
    );

    expect(mockOnVenmoPayment).not.toHaveBeenCalled();

    const amountButton = screen.getByRole('button', {
      name: 'Select $5 payment amount',
    });
    fireEvent.click(amountButton);

    const continueButton = await screen.findByRole('button', {
      name: 'Pay $5 with Venmo',
    });
    fireEvent.click(continueButton);

    expect(mockOnVenmoPayment).toHaveBeenCalledTimes(1);
    const urlArg = mockOnVenmoPayment.mock.calls[0][0];

    expect(mockOnStripePayment).not.toHaveBeenCalled();
    expect(new URL(urlArg).searchParams.get('amount')).toBe('5');
    expect(urlArg).toContain(venmoBaseLink);
    expect(urlArg).toContain('utm_amount=5');
  });

  it('does not promise a payment method when none is available', () => {
    render(<PaySection handle='artist123' />);
    expect(
      screen.getByText('Payments are not available for this artist yet.')
    ).toBeInTheDocument();
  });

  it('renders Venmo payment flow directly when only Venmo is available', () => {
    render(
      <PaySection
        handle='artist123'
        venmoLink='https://venmo.com/user'
        onVenmoPayment={mockOnVenmoPayment}
      />
    );

    expect(
      screen.queryByRole('group', { name: 'Choose a payment method' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Pay $10 with Venmo' })
    ).toBeInTheDocument();
  });

  it('keeps custom amounts in the button without paying on edit', () => {
    render(
      <PaySection
        handle='artist123'
        venmoLink='https://venmo.com/user'
        onVenmoPayment={mockOnVenmoPayment}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom Amount' }), {
      target: { value: '12.50' },
    });
    expect(mockOnVenmoPayment).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Pay $12.50 with Venmo' })
    );
    expect(mockOnVenmoPayment).toHaveBeenCalledWith(
      expect.stringContaining('utm_amount=12.5')
    );
  });
});

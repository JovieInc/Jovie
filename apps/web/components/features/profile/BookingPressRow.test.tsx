import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InquiryRecipient } from '@/lib/contacts/inquiry';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

import { BookingPressRow } from './BookingPressRow';
import { inquiryArtist } from './booking-press-fixture';

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/components/atoms/InvisibleTurnstile', () => ({
  InvisibleTurnstile: () => null,
}));
const booking: InquiryRecipient = {
  category: 'booking',
  territories: [],
  name: 'Elin Strand',
};
const press: InquiryRecipient = { category: 'press', territories: [] };

function show(inquiryRecipients: InquiryRecipient[]) {
  const artist = { ...inquiryArtist, inquiryRecipients };
  const view = render(<BookingPressRow artist={artist} />);
  return view;
}
afterEach(() => vi.unstubAllGlobals());
describe('Booking and Press', () => {
  it('omits the row without eligible contacts', () => {
    expect(show([]).container).toBeEmptyDOMElement();
  });
  it.each([
    ['Press', press],
    ['Booking', booking],
  ] as const)('shows only %s without the switch', (name, item) => {
    show([item]);
    fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByText('Send to ' + name)).toBeVisible();
    expect(screen.queryByText('Book a Show')).toBeNull();
  });
  it('shows one message per invalid field without browser bubbles and focuses the first', () => {
    show([booking, press]);
    fireEvent.click(screen.getByRole('button', { name: 'Booking & Press' }));
    const date = screen.getByLabelText('Date');
    const form = date.closest('form');
    if (!form) throw new Error('Missing form');
    const report = vi.spyOn(form, 'reportValidity');
    expect(form.noValidate).toBe(true);
    fireEvent.click(screen.getByText('Send to Booking'));
    expect(report).not.toHaveBeenCalled();
    expect(date).toHaveFocus();
    expect(date).toHaveAccessibleDescription('Choose a date.');
    expect(screen.getAllByRole('alert')).toHaveLength(4);
    fireEvent.input(date, { target: { value: '2027-04-03' } });
    expect(date).not.toHaveAttribute('aria-invalid');
    expect(screen.getAllByRole('alert')).toHaveLength(3);
    fireEvent.click(screen.getByText('Press'));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.input(screen.getByLabelText('Your outlet'), {
      target: { value: 'North Sound' },
    });
    fireEvent.input(screen.getByLabelText('Your email'), {
      target: { value: 'nora@example' },
    });
    fireEvent.input(screen.getByLabelText('What you need'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByText('Send to Press'));
    expect(screen.getByLabelText('Your email')).toHaveFocus();
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect(screen.getByLabelText('What you need')).toHaveAccessibleDescription(
      'Tell us what you need.'
    );
  });
  it('uses a centered dialog on desktop', () => {
    render(<BookingPressRow desktop artist={inquiryArtist} />);
    fireEvent.click(screen.getByRole('button', { name: 'Booking & Press' }));
    expect(screen.getByTestId('dialog-content')).toHaveAttribute(
      'role',
      'dialog'
    );
  });
  it('keeps booking inputs on blur and parent rerender', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<BookingPressRow artist={inquiryArtist} />);
    fireEvent.click(screen.getByRole('button', { name: 'Booking & Press' }));
    const values = {
      Date: '2027-03-06',
      City: 'Oslo',
      'Venue or event': 'Harbour Hall',
      'Your email': 'nora@example.com',
      'Anything else (optional)': 'Evening',
    };
    for (const [label, value] of Object.entries(values)) {
      const field = screen.getByLabelText(label);
      if (label === 'Date') fireEvent.change(field, { target: { value } });
      else await user.type(field, value);
      fireEvent.blur(field);
    }
    rerender(<BookingPressRow artist={{ ...inquiryArtist }} />);
    for (const [label, value] of Object.entries(values))
      expect(screen.getByLabelText(label)).toHaveValue(value);
    await expectNoA11yViolations(screen.getByRole('dialog'));
  });
  it('retains failed input and the request key until confirmed', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ sent: false }, { status: 502 }))
      .mockResolvedValueOnce(
        Response.json({ sent: false, unconfirmed: true }, { status: 502 })
      )
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(Response.json({ sent: true }));
    vi.stubGlobal('fetch', post);
    show([booking, press]);
    fireEvent.click(
      screen.getByText('Booking & Press', { selector: 'button' })
    );
    expect(screen.getByText(/Goes to Elin Strand/)).toBeVisible();
    fireEvent.click(screen.getByText('Press'));
    fireEvent.change(screen.getByLabelText('Your outlet'), {
      target: { value: 'North Sound' },
    });
    fireEvent.change(screen.getByLabelText('What you need'), {
      target: { value: 'Interview' },
    });
    fireEvent.change(screen.getByLabelText('Your email'), {
      target: { value: 'nora@example.com' },
    });
    fireEvent.click(screen.getByText('Send to Press'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your request wasn’t sent.'
    );
    expect(screen.getByLabelText('Your outlet')).toHaveValue('North Sound');
    fireEvent.click(screen.getByText('Try Again'));
    await screen.findByText('We couldn’t confirm it was sent.');
    fireEvent.click(screen.getByText('Try Again'));
    await screen.findByText('We couldn’t confirm it was sent.');
    fireEvent.click(screen.getByText('Try Again'));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        "Sent to the press contact. They'll reply to nora@example.com."
      )
    );
    expect(post).toHaveBeenCalledTimes(4);
    expect(
      new Set(post.mock.calls.map(call => JSON.parse(call[1].body).requestId))
        .size
    ).toBe(1);
  });
});

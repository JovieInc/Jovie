import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InquiryRecipient } from '@/lib/contacts/inquiry';
import type { Artist } from '@/types/db';
import { BookingPressRow } from './BookingPressRow';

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
  const artist = { id: 'fixture', inquiryRecipients } as Artist;
  const view = render(<BookingPressRow artist={artist} />);
  const dialog = view.container.querySelector('dialog');
  if (dialog) dialog.showModal = () => dialog.setAttribute('open', '');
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
  it('retains failed input and the request key until confirmed', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ sent: false }, { status: 502 }))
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
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Your outlet')).toHaveValue('North Sound');
    fireEvent.click(screen.getByText('Try Again'));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        "Sent to the press contact. They'll reply to nora@example.com."
      )
    );
    expect(JSON.parse(post.mock.calls[1][1].body).requestId).toBe(
      JSON.parse(post.mock.calls[0][1].body).requestId
    );
  });
});

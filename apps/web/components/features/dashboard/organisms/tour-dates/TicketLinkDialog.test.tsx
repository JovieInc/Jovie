import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TicketLinkDialog } from './TicketLinkDialog';

const save = vi.fn();
vi.mock('@/lib/queries/useTourDateMutations', () => ({
  useUpdateTourDateMutation: () => ({ mutateAsync: save }),
}));
it('saves only a valid ticket URL on explicit submission', async () => {
  const user = userEvent.setup();
  render(
    <TicketLinkDialog
      id='show'
      profileId='creator'
      onSaved={vi.fn()}
      onClose={vi.fn()}
    />
  );
  const field = screen.getByLabelText('Ticket Link');
  fireEvent.change(field, { target: { value: 'invalid' } });
  const button = screen.getByRole('button', { name: 'Save' });
  expect(button).toBeDisabled();
  fireEvent.change(field, { target: { value: 'https://example.org/tickets' } });
  expect(save).not.toHaveBeenCalled();
  await user.click(button);
  expect(save).toHaveBeenCalledWith({
    id: 'show',
    ticketUrl: 'https://example.org/tickets',
  });
});

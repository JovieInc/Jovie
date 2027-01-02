import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScoutRow } from '@/lib/leads/scout';
import { eligible, lead, north, row } from './fixtures/scout';
import LeadScout from './LeadScout';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/fetch', () => ({
  fetchWithTimeout: request,
  isForbiddenError: () => false,
}));
vi.mock('@/features/admin/AdminStepUp', () => ({ AdminStepUp: () => null }));

const button = (name: string) => screen.getByRole('button', { name });
describe('scout list', () => {
  beforeEach(() => {
    request.mockReset();
  });
  it('shows a slow read, orders by evidence rather than name, and holds a conflicting pick', async () => {
    const user = userEvent.setup();
    const load = Promise.withResolvers<{ rows: ScoutRow[] }>();
    request
      .mockReturnValueOnce(load.promise)
      .mockRejectedValueOnce(
        new Error('Picked for Playlist through 2027-01-26 (UTC).')
      );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LeadScout
          leads={[north, lead]}
          search=''
          more={false}
          loadingMore={false}
          loadMore={vi.fn()}
        />
      </QueryClientProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading evidence');
    load.resolve({ rows: [{ ...row, leadId: north.id, facts: [] }, eligible] });
    const artists = await screen.findAllByRole('button', { name: /@cobalt-/ });
    expect(artists[0]).toHaveTextContent('cobalt-south');
    await user.click(artists[1]);
    expect(button('Draft A Note')).toBeDisabled();
    await user.click(button('Picked For'));
    await user.selectOptions(screen.getByLabelText(/Test\s*\*/), 'Song test');
    fireEvent.change(screen.getByLabelText(/Test Ends On/), {
      target: { value: '2027-01-01' },
    });
    await user.click(button('Save'));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Picked for Playlist')
    );
    expect(request).toHaveBeenCalledTimes(2);
    expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({
      leadId: north.id,
      action: {
        type: 'pick',
        pick: { purpose: 'Song test', endsOn: '2027-01-01' },
      },
    });
  });
});

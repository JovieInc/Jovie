import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eligible, lead, row, source, today } from './fixtures/scout';
import { ScoutReviewPanel } from './ScoutReviewPanel';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/fetch', () => ({
  fetchWithTimeout: request,
  isForbiddenError: () => false,
}));
const button = (name: string) => screen.getByRole('button', { name });
function panel(review = row) {
  const save = vi.fn();
  render(
    <ScoutReviewPanel lead={lead} row={review} busy={false} save={save} />
  );
  return { user: userEvent.setup(), save };
}

describe('staff scout controls', () => {
  beforeEach(() => {
    request.mockReset();
  });
  it('holds the draft for unknown checks and requires explicit answers and age proof', async () => {
    const { user, save } = panel();
    expect(button('Draft A Note')).toBeDisabled();
    await user.click(button('Edit Checks'));
    for (const name of [
      '18 or over',
      'No manager or label found',
      'Not known to the founder',
      'Address checked',
    ]) {
      const select = screen.getByLabelText(new RegExp(name));
      expect(select).toHaveValue('unknown');
      await user.selectOptions(select, 'yes');
    }
    await user.type(screen.getByLabelText('Public age source'), source.url);
    await user.selectOptions(
      screen.getByLabelText(/Source Check/),
      'confirmed'
    );
    expect(button('Draft A Note')).toBeDisabled();
    await user.click(button('Save'));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: { type: 'checks', checks: eligible.checks },
      })
    );
  });

  it('shows the reservation reason and locked pair beside current evidence, never a send control', async () => {
    const { user, save } = panel({
      ...eligible,
      pick: { purpose: 'Playlist', endsOn: today },
      lastDraft: {
        text: 'The melody on Glass Meadow stood out.',
        at: `${today}T08:00:00Z`,
        score: { spending: 0, momentum: 0 },
      },
    });
    expect(
      screen.getByText(/Picked for Playlist through 2027-01-26/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Locked 2026-12-27 · Spending 0 · Momentum 0/)
    ).toBeInTheDocument();
    expect(screen.getByText('Spending · 1/5')).toBeInTheDocument();
    await user.click(button('Draft A Note'));
    await user.type(
      screen.getByRole('textbox'),
      'Glass Meadow has a lovely bridge.'
    );
    await user.click(button('Save Draft'));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: { type: 'draft', text: 'Glass Meadow has a lovely bridge.' },
      })
    );
    expect(screen.queryByRole('button', { name: /send/i })).toBeNull();
  });

  it('accepts manual dead-page reports without opening them', async () => {
    const { user, save } = panel();
    await user.click(button('Review Paid website'));
    await user.selectOptions(screen.getByLabelText(/Source Check/), 'dead');
    await user.click(button('Save'));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: {
          type: 'fact',
          fact: { key: 'site', source: { ...source, status: 'dead' } },
        },
      })
    );
    expect(request).not.toHaveBeenCalled();
  });
});

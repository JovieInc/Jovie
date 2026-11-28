import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { OpportunityInboxTourDateItem } from '@/lib/connectors/opportunity-inbox-types';
import { OpportunityInboxTourDateRow } from './OpportunityInboxTourDateRow';

function tourDate(
  overrides: Partial<OpportunityInboxTourDateItem> = {}
): OpportunityInboxTourDateItem {
  return {
    id: 'tour-date-1',
    title: 'The Troubadour, Los Angeles',
    startDate: '2026-11-05',
    startTime: '20:00',
    venueName: 'The Troubadour',
    location: 'Los Angeles, CA',
    providerLabel: 'Bandsintown',
    status: 'pending',
    ...overrides,
  };
}

describe('OpportunityInboxTourDateRow', () => {
  it('renders the title and metadata line for a pending item', () => {
    render(
      <OpportunityInboxTourDateRow
        item={tourDate()}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
      />
    );
    expect(screen.getByText('The Troubadour, Los Angeles')).toBeInTheDocument();
    expect(
      screen.getByText(/The Troubadour, Los Angeles, CA/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Confirm Tour Date' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reject Tour Date' })
    ).toBeInTheDocument();
  });

  // JOV-8964: the pending status dot and confirm ring are neutral
  // design-system tokens — never the loud accent-orange.
  it('renders the pending status dot and confirm ring in the neutral token', () => {
    const { container } = render(
      <OpportunityInboxTourDateRow
        item={tourDate()}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
      />
    );
    const row = container.firstElementChild as HTMLElement;
    expect(row).toHaveAttribute('data-status', 'pending');
    const dot = container.querySelector<HTMLSpanElement>('[aria-hidden]');
    expect(dot?.getAttribute('style')).toContain(
      'var(--color-text-secondary-token)'
    );
    expect(dot?.getAttribute('style')).not.toContain('accent-orange');
    const confirm = screen.getByRole('button', { name: 'Confirm Tour Date' });
    expect(confirm.getAttribute('style')).toContain(
      'var(--color-text-secondary-token)'
    );
    expect(confirm.getAttribute('style')).not.toContain('accent-orange');
  });

  it('renders the confirmed state with a persistent ring and no dismiss', () => {
    render(
      <OpportunityInboxTourDateRow
        item={tourDate({ status: 'confirmed' })}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Confirmed' })).toHaveAttribute(
      'style',
      expect.stringContaining('var(--color-accent-green)')
    );
    expect(
      screen.queryByRole('button', { name: 'Reject Tour Date' })
    ).not.toBeInTheDocument();
  });

  it('renders the rejected state without action chrome', () => {
    render(
      <OpportunityInboxTourDateRow
        item={tourDate({ status: 'rejected' })}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Confirm Tour Date' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Reject Tour Date' })
    ).not.toBeInTheDocument();
  });

  it('renders PlainButton confirm and reject as type=button that fire on click', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onReject = vi.fn();

    render(
      <OpportunityInboxTourDateRow
        item={tourDate()}
        onConfirm={onConfirm}
        onReject={onReject}
      />
    );

    const confirm = screen.getByRole('button', { name: 'Confirm Tour Date' });
    const reject = screen.getByRole('button', { name: 'Reject Tour Date' });
    expect(confirm).toHaveAttribute('type', 'button');
    expect(reject).toHaveAttribute('type', 'button');

    await user.click(confirm);
    await user.click(reject);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledTimes(1);
  });
});

describe('OpportunityInboxTourDateRow muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <OpportunityInboxTourDateRow
        item={tourDate()}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
      />
    );
    const classes = Array.from(document.body.querySelectorAll('*')).flatMap(
      el => Array.from(el.classList)
    );
    expect(
      classes.some(c =>
        /^(?:[\w-]+:|\[[^\]]+\]:)*text-tertiary-token(?:\/\d+)?$/.test(c)
      )
    ).toBe(true);
    expect(classes.filter(c => c.includes('text-quaternary-token'))).toEqual(
      []
    );
  });
});

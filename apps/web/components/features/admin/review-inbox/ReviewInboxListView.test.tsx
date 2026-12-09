import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createPilotReviewCase } from '@/lib/ovie/review-inbox/pilot-fixture';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReviewInboxListView } from './ReviewInboxListView';

describe('ReviewInboxListView', () => {
  it('selects a revision from the keyboard table', async () => {
    const onSelect = vi.fn();
    render(
      <ReviewInboxListView
        pilotCase={createPilotReviewCase()}
        selectedRevision='v1'
        onSelect={onSelect}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /Candidate B/i }));
    expect(onSelect).toHaveBeenCalledWith('v2');
  });

  it('has no a11y violations on the revision list and preview', async () => {
    const onSelect = vi.fn();
    const { container } = render(
      <ReviewInboxListView
        pilotCase={createPilotReviewCase()}
        selectedRevision='v1'
        onSelect={onSelect}
      />
    );
    await expectNoA11yViolations(container);
  });
  it('shows the selected revision pressed and each revision status', () => {
    render(
      <ReviewInboxListView
        pilotCase={createPilotReviewCase()}
        selectedRevision='v2'
        onSelect={vi.fn()}
      />
    );

    const selected = screen.getByRole('button', { name: /Candidate B/ });
    const archived = screen.getByRole('button', { name: /Candidate A/ });
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(archived).toHaveAttribute('aria-pressed', 'false');
    expect(archived).toHaveTextContent('Active');
    expect(selected).toHaveTextContent('Archive');
  });

  it('selects a revision from the keyboard', async () => {
    const onSelect = vi.fn();
    render(
      <ReviewInboxListView
        pilotCase={createPilotReviewCase()}
        selectedRevision='v1'
        onSelect={onSelect}
      />
    );

    const target = screen.getByRole('button', { name: /Candidate B/ });
    target.focus();
    await userEvent.keyboard('{Enter}');

    expect(onSelect).toHaveBeenCalledWith('v2');
  });
});

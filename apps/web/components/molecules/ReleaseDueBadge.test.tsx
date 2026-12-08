import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReleaseDueBadge, ReleaseDueClockContext } from './ReleaseDueBadge';

describe('ReleaseDueBadge', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the supplied preview clock without changing live-clock behavior', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-13T12:00:00.000Z'));
    const dueDate = new Date('2026-04-03T12:00:00.000Z');
    const { rerender } = render(
      <ReleaseDueClockContext value={new Date('2026-04-02T12:00:00.000Z')}>
        <ReleaseDueBadge dueDate={dueDate} dueDaysOffset={1} />
      </ReleaseDueClockContext>
    );
    expect(screen.getByText('1d')).toBeVisible();
    rerender(<ReleaseDueBadge dueDate={dueDate} dueDaysOffset={1} />);
    expect(screen.getByText('Overdue')).toBeVisible();
  });

  it('collapses overdue tasks to a simple overdue label', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-02T12:00:00.000Z'));

    render(
      <ReleaseDueBadge
        dueDate={new Date('2014-04-02T12:00:00.000Z')}
        dueDaysOffset={null}
      />
    );

    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('renders the overdue (<=90d) variant with the error token, not raw red-* (JOV-6773)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-02T12:00:00.000Z'));

    render(
      <ReleaseDueBadge
        dueDate={new Date('2026-03-20T12:00:00.000Z')}
        dueDaysOffset={null}
      />
    );

    const badge = screen.getByText('Overdue').closest('span');
    expect(badge?.className).toContain('bg-error');
    expect(badge?.className).not.toMatch(/\bred-\d/);
  });

  it('does not use a native title tooltip on the due badge (JOV-17017)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-01T12:00:00.000Z'));
    render(
      <ReleaseDueBadge
        dueDate={new Date('2026-04-10T12:00:00.000Z')}
        dueDaysOffset={null}
      />
    );
    expect(screen.getByText(/\d+d/)).not.toHaveAttribute('title');
  });

  it('uses the warning token for the set-date prompt', () => {
    render(<ReleaseDueBadge dueDate={null} dueDaysOffset={3} />);
    const prompt = screen.getByRole('button', { name: 'Set date' });
    expect(prompt).toHaveClass('text-warning');
    expect(prompt.className).not.toMatch(/amber-\d/);
  });
});

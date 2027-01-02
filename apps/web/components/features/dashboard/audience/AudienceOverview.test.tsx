import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { summarizeAudience } from '@/lib/audience/overview';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AudienceOverview } from './AudienceOverview';
import { makeAudienceOverview } from './AudienceOverview.fixtures';

describe('AudienceOverview', () => {
  it('labels the shared chart in people and exposes exact counts', async () => {
    const { container } = render(
      <AudienceOverview {...makeAudienceOverview(1204, 312, 86)} />
    );
    expect(
      screen.getByText('86 first visited in the last 90 days.')
    ).toBeVisible();
    expect(screen.getByTestId('audience-overview-growth')).toHaveAccessibleName(
      'People over the last 90 days, from 1,118 to 1,204'
    );
    const slider = screen.getByRole('slider');
    fireEvent.focus(slider);
    expect(screen.getByText('Dec 23 · 1,204 people')).toBeVisible();
    const marker = container.querySelector('line[x1="100%"]');
    expect(marker).toHaveAttribute('x2', '100%');
    fireEvent.change(slider, { target: { value: '0' } });
    expect(slider).toHaveAttribute('aria-valuetext', 'Sep 24 · 1,118 people');
    expect(marker).toHaveAttribute('x1', '0%');
    expect(screen.queryByRole('list')).toBeNull();
    await expectNoA11yViolations(container);
  });
  it.each([
    [2, 0],
    [2, 1],
    [0, 1],
    [0, 0],
    [0, 2],
  ])('counts the oldest day (%i) and today (%i)', (first, last) => {
    const summary = summarizeAudience(
      [
        { type: 'email', day: null, count: 100 },
        { type: 'email', day: '2026-09-25', count: first },
        { type: 'email', day: '2026-12-23', count: last },
      ],
      'identified',
      Date.UTC(2026, 11, 23)
    );
    expect(summary.growth).toHaveLength(90);
    expect(summary.growth[0]).toEqual(100 + first);
    expect(summary.baseline).toBe(100);
    expect(summary.growth.at(-1)).toBe(100 + first + last);
    render(<AudienceOverview {...summary} />);
    expect(Boolean(screen.queryByRole('slider'))).toBe(first + last >= 2);
  });
});

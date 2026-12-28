import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  CompactCountdown,
  getCompactCountdownSegments,
} from './CompactCountdown';

describe('getCompactCountdownSegments', () => {
  it('drops the days column under a day', () => {
    expect(
      getCompactCountdownSegments({ days: 0, hours: 3, minutes: 5 })
    ).toEqual([
      { value: 3, label: 'H' },
      { value: 5, label: 'M' },
    ]);
  });

  it('counts a year or more in years only', () => {
    expect(
      getCompactCountdownSegments({ days: 365, hours: 1, minutes: 1 })
    ).toEqual([{ value: 1, label: 'YR' }]);
    expect(
      getCompactCountdownSegments({ days: 800, hours: 0, minutes: 0 })
    ).toEqual([{ value: 2, label: 'YRS' }]);
  });
});

describe('CompactCountdown states (axe)', () => {
  it('renders days, hours and minutes', async () => {
    const { container } = render(
      <CompactCountdown timeLeft={{ days: 14, hours: 3, minutes: 22 }} />
    );
    expect(screen.getByText('14')).toBeVisible();
    expect(screen.getByText('D')).toHaveClass('text-secondary-token');
    expect(screen.getByText('22')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('renders the empty state as zero hours and minutes', async () => {
    const { container } = render(
      <CompactCountdown timeLeft={{ days: 0, hours: 0, minutes: 0 }} />
    );
    expect(screen.getAllByText('0')).toHaveLength(2);
    expect(screen.queryByText('D')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders the longest row right to left without axe violations', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <CompactCountdown timeLeft={{ days: 364, hours: 23, minutes: 59 }} />
      </div>
    );
    expect(screen.getByText('364')).toBeVisible();
    await expectNoA11yViolations(container);
  });
});

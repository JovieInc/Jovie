import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { GrowthBoard } from './GrowthBoard';

describe('GrowthBoard', () => {
  it('distinguishes zero paid from missing data and presents served intervals', () => {
    render(
      <GrowthBoard
        rows={[
          {
            id: 'footer',
            name: 'Via Jovie footer',
            rung: 0,
            paid: 0,
            loadedCac: { median: 24, lower: 18, upper: 39 },
            paybackMonths: { median: 5, lower: 2, upper: 21 },
            decision: { label: 'Review', date: '2027-01-04' },
          },
          { id: 'ads', name: 'Prospecting ads', decision: { label: 'Locked' } },
        ]}
      />
    );
    const footer = within(
      screen.getByRole('row', { name: /Via Jovie footer/ })
    );
    expect(footer.getByText('0', { selector: 'td' })).toBeInTheDocument();
    expect(footer.getByText('$24.00')).toBeInTheDocument();
    expect(
      footer.getByRole('img', { name: 'Rung 0 of 4' })
    ).toBeInTheDocument();
    expect(
      footer.getByRole('img', {
        name: /Median 5 months, 80% interval 2 to 21 months/,
      })
    ).toBeInTheDocument();
    expect(footer.getByText('2027-01-04')).toHaveAttribute(
      'datetime',
      '2027-01-04'
    );
    const ads = within(screen.getByRole('row', { name: /Prospecting ads/ }));
    expect(ads.getByText('Locked')).toBeInTheDocument();
    expect(ads.getAllByText('Unknown')).toHaveLength(4);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('distinguishes loading from an empty result', () => {
    const { rerender } = render(<GrowthBoard />);
    expect(
      screen.getByRole('region', { name: 'Growth Board' })
    ).toHaveAttribute('aria-busy', 'true');
    rerender(<GrowthBoard rows={[]} />);
    expect(
      screen.getByText('No growth channels available.')
    ).toBeInTheDocument();
  });

  it('has no a11y violations with measured and unknown cells', async () => {
    const { container } = render(
      <GrowthBoard
        rows={[
          { id: 'footer', name: 'Via Jovie footer', rung: 1, paid: 8 },
          { id: 'ads', name: 'Prospecting ads', decision: { label: 'Locked' } },
        ]}
      />
    );
    await expectNoA11yViolations(container);
  });
});

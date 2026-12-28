import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ContributionGraph } from './contribution-graph';
import type { ContributionData } from './contribution-graph.types';

const data: readonly ContributionData[] = [
  { date: '2026-01-02', count: 3, level: 2 },
  {
    date: '2026-02-13',
    count: 9,
    level: 4,
    accentColor: '#11AFFF',
    label: 'Release day push',
  },
  { date: '2026-03-13', count: 1, level: 1, accentMuted: true },
];

describe('ContributionGraph', () => {
  it('names the graph for assistive technology and paints one cell per day', () => {
    const { container } = render(<ContributionGraph data={data} year={2026} />);
    expect(
      screen.getByRole('img', { name: 'Contribution graph for 2026' })
    ).toBeInTheDocument();
    expect(container.querySelectorAll('.aspect-square')).toHaveLength(53 * 7);
  });

  it('honours a custom aria label', () => {
    render(<ContributionGraph data={data} year={2026} ariaLabel='Rhythm' />);
    expect(screen.getByRole('img', { name: 'Rhythm' })).toBeInTheDocument();
  });

  it('uses a provided activity label in the cell tooltip', () => {
    const { container } = render(<ContributionGraph data={data} year={2026} />);
    const titled = [...container.querySelectorAll('[title]')].map(node =>
      node.getAttribute('title')
    );
    expect(titled.some(title => title?.includes('Release day push'))).toBe(
      true
    );
  });

  it('renders an empty year without throwing', () => {
    const { container } = render(<ContributionGraph data={[]} year={2026} />);
    expect(container.querySelector('[title*="Not measured"]')).not.toBeNull();
    expect(container.querySelectorAll('.aspect-square')).toHaveLength(53 * 7);
    expect(screen.getByText('Less')).toBeInTheDocument();
    expect(screen.getByText('More')).toBeInTheDocument();
  });

  it('omits legend and tooltips when asked', () => {
    const { container } = render(
      <ContributionGraph
        data={data}
        year={2026}
        showLegend={false}
        showTooltips={false}
      />
    );
    expect(screen.queryByText('Less')).toBeNull();
    expect(container.querySelector('[title]')).toBeNull();
  });

  it('has no axe violations', async () => {
    const { container } = render(<ContributionGraph data={data} year={2026} />);
    await expectNoA11yViolations(container);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { PerformanceCard } from './PerformanceCard';

describe('PerformanceCard', () => {
  it('renders the title and metric label', () => {
    render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{ '7d': [10, 12, 14, 16, 18, 20, 22] }}
        trend='up'
        delta={12}
      />
    );
    const title = screen.getByText('Smart Link');
    expect(title).toBeInTheDocument();
    expect(title.className).toContain('tracking-normal');
    expect(title.className).not.toMatch(/\buppercase\b/);
    expect(screen.getByText('clicks')).toBeInTheDocument();
  });

  it('hides the range selector when only one range is supplied', () => {
    render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{ '7d': [10, 12, 14] }}
        trend='up'
        delta={5}
      />
    );
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('renders a tab for every supplied range', () => {
    render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{
          '7d': [1, 2],
          '30d': [3, 4],
          '90d': [5, 6],
        }}
        trend='flat'
        delta={0}
      />
    );
    expect(screen.getAllByRole('tab').length).toBe(3);
  });

  it('switches the active range when a tab is clicked', () => {
    render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{ '7d': [1, 2], '30d': [3, 4] }}
        trend='flat'
        delta={0}
        initialRange='7d'
      />
    );
    expect(
      screen.getByRole('tab', { name: '7d', selected: true })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '30d' }));
    expect(
      screen.getByRole('tab', { name: '30d', selected: true })
    ).toBeInTheDocument();
  });

  it('shows the down arrow when trend is down', () => {
    const { container } = render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{ '7d': [10, 8, 6] }}
        trend='down'
        delta={-15}
      />
    );
    // A drop in a higher-is-better metric reads as bad news.
    expect(container.innerHTML).toContain('text-error-text');
  });

  it('reads a drop as good news when lower is better', () => {
    const { container } = render(
      <PerformanceCard
        title='Skips'
        metricLabel='skips'
        pointsByRange={{ '7d': [10, 8, 6] }}
        trend='down'
        polarity='lower-is-better'
        delta={-15}
      />
    );
    expect(container.innerHTML).toContain('text-success-text');
    expect(container.innerHTML).toContain('var(--color-success-text)');
  });

  it('falls back to the first surfaced range when initialRange is missing', () => {
    render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{ '30d': [1, 2, 3], '90d': [4, 5, 6, 7] }}
        trend='up'
        delta={1}
        initialRange='7d'
      />
    );
    expect(
      screen.getByRole('tab', { name: '30d', selected: true })
    ).toBeInTheDocument();
  });
});

describe('JOV-5466 token retire', () => {
  it('does not keep retired --linear-app-* tokens', () => {
    const source = readFileSync(
      resolve(__dirname, './PerformanceCard.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/--linear-app-/);
  });

  it('colours the trend with semantic tokens and keeps tabs axe-clean', async () => {
    const props = {
      title: 'Smart Link',
      metricLabel: 'clicks',
      pointsByRange: { '7d': [10, 12, 14], '30d': [8, 9, 12, 14] },
      delta: 12,
    };
    const { container, rerender } = render(
      <PerformanceCard {...props} trend='up' />
    );
    const up = screen.getByText('12%');
    expect(up).toHaveClass('text-success-text');
    expect(up.className).not.toMatch(/cyan/);
    await expectNoA11yViolations(container);

    rerender(<PerformanceCard {...props} trend='down' />);
    const down = screen.getByText('12%');
    expect(down).toHaveClass('text-error-text');
    expect(down.className).not.toMatch(/rose/);

    const tab = screen.getByRole('tab', { name: '30d' });
    expect(tab).toHaveAttribute('type', 'button');
    fireEvent.click(tab);
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).toHaveClass('ring-(--app-shell-border)');
    expect(tab.className).not.toMatch(/white/);
    await expectNoA11yViolations(container);
  });

  it('renders without any series, axe-clean', async () => {
    const { container } = render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{}}
        trend='flat'
        delta={0}
      />
    );
    await expectNoA11yViolations(container);
  });
});

describe('PerformanceCard muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <PerformanceCard
        title='Smart Link'
        metricLabel='clicks'
        pointsByRange={{ '7d': [10, 12, 14, 16, 18, 20, 22] }}
        trend='up'
        delta={12}
      />
    );
    expectTertiaryNotQuaternary();
  });
});

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getComparison } from '@/content/comparisons';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ComparisonPageContent } from './ComparisonPageContent';

vi.mock('@/lib/analytics', () => ({ track: vi.fn(), page: vi.fn() }));

const data = getComparison('linktree');

if (!data) {
  throw new Error('Missing canonical linktree comparison fixture');
}

describe('ComparisonPageContent certificate', () => {
  it('renders the checked-in comparison axe-clean', async () => {
    const { container } = render(<ComparisonPageContent data={data} />);

    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(
      data.features.length + 1
    );
    expect(
      screen.getByRole('columnheader', { name: data.competitor })
    ).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('keeps every FAQ answer visible without accordion controls', async () => {
    const { container } = render(<ComparisonPageContent data={data} />);

    expect(screen.getByTestId('marketing-section-faq')).toHaveAttribute(
      'data-layout-contract',
      'visible-faq-answers'
    );
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    for (const item of data.faq) {
      expect(
        screen.getByRole('heading', { name: item.question })
      ).toBeVisible();
      expect(screen.getByText(item.answer)).toBeVisible();
    }
    await expectNoA11yViolations(container);
  });

  it('renders an empty matrix and no questions axe-clean', async () => {
    const { container } = render(
      <ComparisonPageContent data={{ ...data, features: [], faq: [] }} />
    );

    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(
      1
    );
    expect(
      screen.queryByRole('heading', { name: data.faq[0].question })
    ).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps long copy inside a right-to-left document axe-clean', async () => {
    const headline = 'Jovie vs Linktree for artists who release often. '.repeat(
      3
    );
    const { container } = render(
      <div dir='rtl'>
        <ComparisonPageContent
          data={{ ...data, heroHeadline: headline.trim() }}
        />
      </div>
    );

    expect(
      screen.getByRole('heading', { level: 1, name: headline.trim() })
    ).toBeVisible();
    await expectNoA11yViolations(container);
  });
});

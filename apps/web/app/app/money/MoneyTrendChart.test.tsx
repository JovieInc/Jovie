import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MoneyTrendChart } from './MoneyTrendChart';

const points = [
  {
    date: '2020-01-01',
    income: 2,
    personalExpenses: 1,
    creatorExpenses: 3,
    netCashFlow: -2,
    cashBalance: 10,
  },
  {
    date: '2020-01-02',
    income: 4,
    personalExpenses: 1,
    creatorExpenses: 1,
    netCashFlow: 2,
    cashBalance: 12,
  },
];

describe('MoneyTrendChart', () => {
  it('keeps the plot frame while changing windows, toggling series and refreshing data', () => {
    const { rerender } = render(<MoneyTrendChart points={points} />);
    const chart = screen.getByRole('img', { name: /0 daily points/ });
    const frame = chart.parentElement?.parentElement;
    expect(frame).toHaveClass('h-56');

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByRole('img', { name: /2 daily points/ })).toBe(chart);
    expect(chart.querySelectorAll('path[stroke]')).toHaveLength(5);

    fireEvent.click(screen.getByRole('button', { name: 'Cash Balance' }));
    expect(chart.querySelectorAll('path[stroke]')).toHaveLength(4);

    rerender(<MoneyTrendChart points={[]} />);
    expect(screen.getByRole('img', { name: /0 daily points/ })).toBe(chart);
    expect(chart.parentElement?.parentElement).toBe(frame);
    expect(chart.querySelectorAll('path[stroke]')).toHaveLength(0);
  });
});

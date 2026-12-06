import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataNumberOptions } from '@/lib/utils/format-number';
import { DataValue } from './DataValue';

type ValueCase = [
  string | number | null | undefined,
  DataNumberOptions | undefined,
  string,
];

const compact = { notation: 'compact' } as const;
const percent = { kind: 'percent' } as const;
const signed = { signed: true } as const;
const usd = { kind: 'currency', currency: 'USD' } as const;
const decimal = { kind: 'decimal' } as const;
const german = { locale: 'de-DE' } as const;
const longUrl = `https://example.org/${'a'.repeat(300)}`;

const cases: ValueCase[] = [
  [0, undefined, '0'],
  [-0, undefined, '0'],
  [1, undefined, '1'],
  [-1, undefined, '-1'],
  [998, undefined, '998'],
  [1000, undefined, '1,000'],
  [1234, undefined, '1,234'],
  [-1234, undefined, '-1,234'],
  [1e9, undefined, '1,000,000,000'],
  [Number.MAX_SAFE_INTEGER, undefined, '9,007,199,254,740,991'],
  [null, undefined, '—'],
  [undefined, undefined, '—'],
  [NaN, undefined, '—'],
  [Infinity, undefined, '—'],
  [-Infinity, undefined, '—'],
  [0, compact, '0'],
  [999, compact, '999'],
  [1000, compact, '1K'],
  [1234, compact, '1.2K'],
  [-1234, compact, '-1.2K'],
  [3_400_000, compact, '3.4M'],
  [1e9, compact, '1B'],
  [1e12, compact, '1T'],
  [1.234, decimal, '1.23'],
  [-1.234, decimal, '-1.23'],
  [1.234, { ...decimal, ...german }, '1,23'],
  [1234, german, '1.234'],
  [1234, { unit: 'streams' }, '1,234\u2009streams'],
  [0, { unit: 'plays' }, '0\u2009plays'],
  [null, { unit: 'plays' }, '—'],
  [0, percent, '0%'],
  [1, percent, '100%'],
  [0.12345, percent, '12.3%'],
  [-0.009, percent, '-0.9%'],
  [0.12345, { ...percent, ...german }, '12,3\u00a0%'],
  [0, { ...percent, ...signed }, '0%'],
  [-0.0001, { ...percent, ...signed }, '0%'],
  [0.01, { ...percent, ...signed }, '+1%'],
  [-0.01, { ...percent, ...signed }, '-1%'],
  [0, usd, '$0.00'],
  [12.3, usd, '$12.30'],
  [-1234.5, usd, '-$1,234.50'],
  [1234.5, { kind: 'currency', currency: 'EUR', ...german }, '1.234,50\u00a0€'],
  [100, { kind: 'currency', currency: 'JPY' }, '¥100'],
  ['Artist title', undefined, 'Artist title'],
  [longUrl, undefined, longUrl],
];

describe('data display eval', () => {
  it.each(cases)(
    'renders value %j with the expected display contract',
    (value, format, expected) => {
      const { container } = render(<DataValue value={value} format={format} />);
      const root = container.firstElementChild;
      expect(root).toHaveClass('tabular-nums');
      expect(root?.lastElementChild?.lastElementChild?.textContent).toBe(
        expected
      );
      expect(root?.lastElementChild).toHaveClass('truncate');

      if (expected === '—') {
        expect(root).toHaveAttribute('data-value-state', 'missing');
        expect(screen.getByText('No value')).toBeInTheDocument();
      } else if (format?.notation !== 'compact') {
        expect(root?.lastElementChild).toHaveAttribute('title', expected);
      }
    }
  );

  it('shows the exact value in a compact number tooltip', () => {
    const { container } = render(<DataValue value={1234} format={compact} />);
    expect(screen.getByText('1.2K')).toBeInTheDocument();
    expect(container.querySelector('[title]')).toHaveAttribute(
      'title',
      '1,234'
    );
  });

  it('swaps state in the same slot and lets the user retry with the last value visible', () => {
    const onRetry = vi.fn();
    const { container, rerender } = render(
      <DataValue value={undefined} state={{ kind: 'loading' }} />
    );
    const slot = container.firstElementChild;
    expect(screen.getByRole('status')).toHaveTextContent('Loading value');
    rerender(
      <DataValue value={1e9} state={{ kind: 'stale', updatedAgo: '2 min' }} />
    );
    expect(slot).toHaveTextContent('1,000,000,000');
    expect(slot).toHaveTextContent('Updated 2 min ago');
    rerender(<DataValue value={1e9} state={{ kind: 'error', onRetry }} />);
    expect(container.firstElementChild).toBe(slot);
    expect(slot).toHaveTextContent('1,000,000,000');
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry Loading Value' })
    );
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

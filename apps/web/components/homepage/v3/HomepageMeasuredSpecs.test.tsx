import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOME_SPEC } from '@/data/homepageSpec';
import {
  SPEC_METRICS,
  SPEC_RECEIPT_MAX_AGE_MS,
} from '@/data/product-truth/spec-receipts';
import generatedReceipts from '@/data/product-truth/spec-receipts.gen.json';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomepageMeasuredSpecs } from './HomepageMeasuredSpecs';

afterEach(() => {
  vi.useRealTimers();
});

describe('HomepageMeasuredSpecs', () => {
  it('renders every numeric value from the generated file or DSP registry', () => {
    vi.useFakeTimers();
    vi.setSystemTime(
      Math.max(
        ...Object.values(generatedReceipts).map(receipt =>
          Date.parse(receipt.measuredAt)
        )
      )
    );
    render(<HomepageMeasuredSpecs listenServices={HOME_SPEC.listen} />);

    const expectedCells: Record<string, string> = {
      'Supported streaming services': String(HOME_SPEC.listen),
      ...Object.fromEntries(
        Object.entries(generatedReceipts).map(([id, receipt]) => [
          SPEC_METRICS[id as keyof typeof SPEC_METRICS].label,
          `${receipt.value}${receipt.unit === '%' ? '%' : receipt.unit && ` ${receipt.unit}`}`,
        ])
      ),
    };
    const cells = screen.getAllByRole('definition');
    expect(cells).toHaveLength(Object.keys(expectedCells).length);
    for (const cell of cells) {
      const label = cell.previousElementSibling?.textContent ?? '';
      expect(label).toBeOneOf(Object.keys(expectedCells));
      expect(cell.textContent).toBe(expectedCells[label]);
    }
  });

  it('rechecks receipts when a tab becomes visible again', () => {
    vi.useFakeTimers();
    const measuredAt = Math.max(
      ...Object.values(generatedReceipts).map(receipt =>
        Date.parse(receipt.measuredAt)
      )
    );
    vi.setSystemTime(measuredAt);
    render(<HomepageMeasuredSpecs listenServices={HOME_SPEC.listen} />);

    vi.setSystemTime(measuredAt + SPEC_RECEIPT_MAX_AGE_MS);
    fireEvent(document, new Event('visibilitychange'));

    expect(screen.getAllByRole('definition')).toHaveLength(1);
  });

  it('renders accessible markup with and without measurements', async () => {
    const { container, rerender } = render(
      <HomepageMeasuredSpecs listenServices={HOME_SPEC.listen} />
    );
    await expectNoA11yViolations(container);
    rerender(
      <HomepageMeasuredSpecs listenServices={HOME_SPEC.listen} receipts={{}} />
    );
    expect(screen.getAllByRole('definition')).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it('removes expired cells even when the page stays open', () => {
    vi.useFakeTimers();
    const expiresAt =
      Math.max(
        ...Object.values(generatedReceipts).map(receipt =>
          Date.parse(receipt.measuredAt)
        )
      ) + SPEC_RECEIPT_MAX_AGE_MS;
    vi.setSystemTime(expiresAt - 1);
    render(<HomepageMeasuredSpecs listenServices={HOME_SPEC.listen} />);
    expect(screen.getAllByRole('definition').length).toBeGreaterThan(1);

    act(() => vi.advanceTimersByTime(1));

    expect(screen.getAllByRole('definition')).toHaveLength(1);
    expect(screen.getByRole('definition').textContent).toBe(
      String(HOME_SPEC.listen)
    );
  });
});

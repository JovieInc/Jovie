import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  DATE_PICKER_PLACEHOLDER,
  DatePicker,
  formatDatePickerValue,
  parseDatePickerValue,
} from './DatePicker';

describe('DatePicker', () => {
  it('renders the stored date and falls back to the placeholder', async () => {
    const filled = render(<DatePicker value='2026-11-14' onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Nov 14, 2026' })).toBeVisible();
    await expectNoA11yViolations(filled.container);
    filled.unmount();

    const empty = render(<DatePicker value='' onChange={vi.fn()} />);
    expect(
      screen.getByRole('button', { name: DATE_PICKER_PLACEHOLDER })
    ).toBeVisible();
    await expectNoA11yViolations(empty.container);
  });

  it('opens the calendar grid on an explicit press', async () => {
    const user = userEvent.setup();
    render(<DatePicker value='' onChange={vi.fn()} />);

    await user.click(
      screen.getByRole('button', { name: DATE_PICKER_PLACEHOLDER })
    );
    expect(await screen.findByTestId('popover-content')).toHaveClass('p-1');

    expect(
      await screen.findByRole('grid', {}, { timeout: 8000 })
    ).toBeInTheDocument();
  }, 15_000);

  it('parses strict and legacy stored values', () => {
    expect(parseDatePickerValue('2026-11-14')).toBeInstanceOf(Date);
    expect(parseDatePickerValue('not a date')).toBeUndefined();
    expect(formatDatePickerValue('2026-11-14T20:00:00Z')).toBe('Nov 14, 2026');
    expect(formatDatePickerValue('')).toBe(DATE_PICKER_PLACEHOLDER);
  });
});

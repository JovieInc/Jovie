import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/atoms/Calendar', () => ({
  Calendar: ({ onSelect }: { onSelect?: (date: Date | undefined) => void }) => (
    <button
      type='button'
      data-testid='calendar-select-date'
      onClick={() => onSelect?.(new Date('2030-05-20T12:00:00.000Z'))}
    >
      Select May 20 2030
    </button>
  ),
}));

import { formatDatePickerValue } from '@/components/molecules/DatePicker';
import {
  getReleaseSchedulingFixture,
  RELEASE_SCHEDULING_COPY,
} from '@/data/releaseSchedulingCopy';
import { ReleaseScheduleFields } from './ReleaseScheduleFields';

describe('ReleaseScheduleFields', () => {
  it('shows the release form dates and stores a new release date', async () => {
    const user = userEvent.setup();
    render(<ReleaseScheduleFields />);

    expect(
      screen.getByText(RELEASE_SCHEDULING_COPY.fields.releaseDate)
    ).toBeVisible();
    expect(
      screen.getByText(RELEASE_SCHEDULING_COPY.fields.revealDate)
    ).toBeVisible();
    expect(
      screen.getByText(RELEASE_SCHEDULING_COPY.fields.revealHelp)
    ).toBeVisible();

    const fixture = getReleaseSchedulingFixture();
    const releaseDate = formatDatePickerValue(fixture.releaseDate);
    const revealDate = formatDatePickerValue(fixture.revealDate);
    const releaseTrigger = screen.getByRole('button', {
      name: RELEASE_SCHEDULING_COPY.fields.releaseDate,
    });
    const revealTrigger = screen.getByRole('button', {
      name: RELEASE_SCHEDULING_COPY.fields.revealDate,
    });
    expect(releaseTrigger).toHaveTextContent(releaseDate);
    expect(revealTrigger).toHaveTextContent(revealDate);

    await user.click(releaseTrigger);
    await user.click(screen.getByTestId('calendar-select-date'));

    expect(releaseTrigger).toHaveTextContent('May 20, 2030');
    expect(revealTrigger).toHaveTextContent(revealDate);
  });

  it.each([
    ['today', new Date('2026-12-24T06:00:00.000Z')],
    ['a year from now', new Date('2027-12-24T23:30:00.000Z')],
  ])('keeps both example dates ahead of %s, reveal first (A048)', (_, now) => {
    const { releaseDate, revealDate } = getReleaseSchedulingFixture(now);
    const today = now.toISOString().slice(0, 10);
    expect(revealDate > today).toBe(true);
    expect(releaseDate > revealDate).toBe(true);
  });

  it('shows the dates the server rendered, so hydration matches the HTML', () => {
    render(
      <ReleaseScheduleFields
        fixture={{ releaseDate: '2031-03-14', revealDate: '2031-02-28' }}
      />
    );
    expect(
      screen.getByRole('button', {
        name: RELEASE_SCHEDULING_COPY.fields.releaseDate,
      })
    ).toHaveTextContent(formatDatePickerValue('2031-03-14'));
    expect(
      screen.getByRole('button', {
        name: RELEASE_SCHEDULING_COPY.fields.revealDate,
      })
    ).toHaveTextContent(formatDatePickerValue('2031-02-28'));
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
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
import { getReleaseSchedulingFixture } from '@/data/releaseSchedulingCopy';
import {
  isFutureReleaseDate,
  RELEASE_SCHEDULE_FIELDS_COPY,
  ReleaseScheduleFields,
} from './ReleaseScheduleFields';

function Harness({
  initialReleaseDate = '',
  initialRevealDate = '',
}: {
  readonly initialReleaseDate?: string;
  readonly initialRevealDate?: string;
}) {
  const [releaseDate, setReleaseDate] = useState(initialReleaseDate);
  const [revealDate, setRevealDate] = useState(initialRevealDate);
  return (
    <ReleaseScheduleFields
      releaseDate={releaseDate}
      revealDate={revealDate}
      onReleaseDateChange={setReleaseDate}
      onRevealDateChange={setRevealDate}
    />
  );
}

describe('ReleaseScheduleFields', () => {
  it('shows the release form dates and stores a new release date', async () => {
    const user = userEvent.setup();
    const fixture = getReleaseSchedulingFixture();
    render(
      <Harness
        initialReleaseDate={fixture.releaseDate}
        initialRevealDate={fixture.revealDate}
      />
    );

    expect(
      screen.getByText(RELEASE_SCHEDULE_FIELDS_COPY.releaseDate)
    ).toBeVisible();
    expect(
      screen.getByText(RELEASE_SCHEDULE_FIELDS_COPY.revealDate)
    ).toBeVisible();
    expect(
      screen.getByText(RELEASE_SCHEDULE_FIELDS_COPY.revealHelp)
    ).toBeVisible();

    const releaseDate = formatDatePickerValue(fixture.releaseDate);
    const revealDate = formatDatePickerValue(fixture.revealDate);
    const releaseTrigger = screen.getByRole('button', {
      name: RELEASE_SCHEDULE_FIELDS_COPY.releaseDate,
    });
    const revealTrigger = screen.getByRole('button', {
      name: RELEASE_SCHEDULE_FIELDS_COPY.revealDate,
    });
    expect(releaseTrigger).toHaveTextContent(releaseDate);
    expect(revealTrigger).toHaveTextContent(revealDate);

    await user.click(releaseTrigger);
    await user.click(screen.getByTestId('calendar-select-date'));

    expect(releaseTrigger).toHaveTextContent('May 20, 2030');
    expect(revealTrigger).toHaveTextContent(revealDate);
  });

  it('offers the reveal date only once the release date is in the future', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(
      screen.queryByRole('button', {
        name: RELEASE_SCHEDULE_FIELDS_COPY.revealDate,
      })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: RELEASE_SCHEDULE_FIELDS_COPY.releaseDate,
      })
    );
    await user.click(screen.getByTestId('calendar-select-date'));

    expect(
      screen.getByRole('button', {
        name: RELEASE_SCHEDULE_FIELDS_COPY.revealDate,
      })
    ).toHaveTextContent('Pick a date');
  });

  it('hides the reveal date for a past release date', () => {
    render(<Harness initialReleaseDate='2001-01-01' />);
    expect(isFutureReleaseDate('2001-01-01')).toBe(false);
    expect(
      screen.queryByText(RELEASE_SCHEDULE_FIELDS_COPY.revealDate)
    ).not.toBeInTheDocument();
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
});

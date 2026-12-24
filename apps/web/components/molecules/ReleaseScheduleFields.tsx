'use client';

import { startOfToday } from 'date-fns';
import { useMemo } from 'react';
import {
  DatePicker,
  parseDatePickerValue,
} from '@/components/molecules/DatePicker';
import { DrawerFormField } from '@/components/molecules/drawer/DrawerFormField';

export const RELEASE_SCHEDULE_FIELDS_COPY = {
  releaseDate: 'Release Date',
  revealDate: 'Reveal Date',
  revealHelp:
    'Leave blank to keep this off the public profile until release day.',
} as const;

export interface ReleaseScheduleFieldsProps {
  /** `YYYY-MM-DD`, or empty when no date is picked. */
  readonly releaseDate: string;
  readonly revealDate: string;
  readonly onReleaseDateChange: (value: string) => void;
  readonly onRevealDateChange: (value: string) => void;
}

/** Whether a picked release date falls after today, so it is scheduled. */
export function isFutureReleaseDate(value: string): boolean {
  const parsed = parseDatePickerValue(value);
  return parsed ? parsed > startOfToday() : false;
}

/**
 * The release form's date fields: the release date and, for a future
 * release, the reveal date. One component for the add-release sidebar and
 * /product/release-scheduling, so the page shows the form the app uses.
 */
export function ReleaseScheduleFields({
  releaseDate,
  revealDate,
  onReleaseDateChange,
  onRevealDateChange,
}: Readonly<ReleaseScheduleFieldsProps>) {
  const isFutureRelease = useMemo(
    () => isFutureReleaseDate(releaseDate),
    [releaseDate]
  );

  return (
    <div data-testid='release-schedule-fields' className='space-y-3.5'>
      <DrawerFormField
        label={RELEASE_SCHEDULE_FIELDS_COPY.releaseDate}
        htmlFor='release-date'
      >
        <DatePicker
          id='release-date'
          value={releaseDate}
          onChange={onReleaseDateChange}
          disablePortal
        />
      </DrawerFormField>

      {isFutureRelease && (
        <DrawerFormField
          label={RELEASE_SCHEDULE_FIELDS_COPY.revealDate}
          htmlFor='reveal-date'
        >
          <DatePicker
            id='reveal-date'
            value={revealDate}
            onChange={onRevealDateChange}
          />
          <p className='mt-1 text-2xs text-tertiary-token'>
            {RELEASE_SCHEDULE_FIELDS_COPY.revealHelp}
          </p>
        </DrawerFormField>
      )}
    </div>
  );
}

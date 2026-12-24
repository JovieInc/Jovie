'use client';

import { useState } from 'react';
import { DatePicker } from '@/components/molecules/DatePicker';
import {
  getReleaseSchedulingFixture,
  RELEASE_SCHEDULING_COPY,
} from '@/data/releaseSchedulingCopy';

export interface ReleaseScheduleFieldsProps {
  /**
   * Example dates worked out on the server. Pass them from the server
   * render so the client hydrates the same dates the HTML was built with.
   */
  readonly fixture?: ReturnType<typeof getReleaseSchedulingFixture>;
}

/** Live release date and reveal date fields from the release form. */
export function ReleaseScheduleFields({
  fixture: serverFixture,
}: Readonly<ReleaseScheduleFieldsProps> = {}) {
  const { fields } = RELEASE_SCHEDULING_COPY;
  const [fixture] = useState(
    () => serverFixture ?? getReleaseSchedulingFixture()
  );
  const [releaseDate, setReleaseDate] = useState<string>(fixture.releaseDate);
  const [revealDate, setRevealDate] = useState<string>(fixture.revealDate);

  return (
    <div data-testid='release-schedule-fields' className='flex flex-col gap-4'>
      <div className='flex flex-col gap-1.5'>
        <label
          htmlFor='release-date'
          className='text-2xs font-medium tracking-tight text-secondary-token'
        >
          {fields.releaseDate}
        </label>
        <DatePicker
          id='release-date'
          value={releaseDate}
          onChange={setReleaseDate}
        />
      </div>
      <div className='flex flex-col gap-1.5'>
        <label
          htmlFor='reveal-date'
          className='text-2xs font-medium tracking-tight text-secondary-token'
        >
          {fields.revealDate}
        </label>
        <DatePicker
          id='reveal-date'
          value={revealDate}
          onChange={setRevealDate}
        />
        <p className='text-2xs text-tertiary-token'>{fields.revealHelp}</p>
      </div>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { ReleaseScheduleFields } from '@/components/molecules/ReleaseScheduleFields';
import type { getReleaseSchedulingFixture } from '@/data/releaseSchedulingCopy';

interface ReleaseSchedulingFieldsProps {
  /**
   * Example dates worked out on the server, so the client hydrates the same
   * dates the HTML was built with.
   */
  readonly fixture: ReturnType<typeof getReleaseSchedulingFixture>;
}

/** The release form's date fields, live, with the page's example dates. */
export function ReleaseSchedulingFields({
  fixture,
}: Readonly<ReleaseSchedulingFieldsProps>) {
  const [releaseDate, setReleaseDate] = useState<string>(fixture.releaseDate);
  const [revealDate, setRevealDate] = useState<string>(fixture.revealDate);

  return (
    <ReleaseScheduleFields
      releaseDate={releaseDate}
      revealDate={revealDate}
      onReleaseDateChange={setReleaseDate}
      onRevealDateChange={setRevealDate}
    />
  );
}

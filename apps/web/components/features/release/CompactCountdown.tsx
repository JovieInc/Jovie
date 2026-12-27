/**
 * The one-line release countdown ("14 D 3 H 22 M"), without the clock: the
 * live ReleaseCountdown ticks it on the release page, and server-rendered
 * pictures of that page draw it from a fixed time left.
 */

type CountdownTimeLeft = Readonly<{
  days: number;
  hours: number;
  minutes: number;
}>;

type CompactCountdownSegment = {
  readonly value: number;
  readonly label: 'YR' | 'YRS' | 'D' | 'H' | 'M';
};

const DAYS_PER_YEAR = 365;

export function getCompactCountdownSegments(
  timeLeft: CountdownTimeLeft
): readonly CompactCountdownSegment[] {
  if (timeLeft.days >= DAYS_PER_YEAR) {
    const years = Math.max(1, Math.floor(timeLeft.days / DAYS_PER_YEAR));
    return [
      {
        value: years,
        label: years === 1 ? 'YR' : 'YRS',
      },
    ];
  }

  return [
    ...(timeLeft.days > 0
      ? [{ value: timeLeft.days, label: 'D' as const }]
      : []),
    { value: timeLeft.hours, label: 'H' },
    { value: timeLeft.minutes, label: 'M' },
  ];
}

export function CompactCountdown({
  timeLeft,
}: Readonly<{ timeLeft: CountdownTimeLeft }>) {
  return (
    <div className='flex items-baseline gap-2.5 tabular-nums'>
      {getCompactCountdownSegments(timeLeft).map(segment => (
        <span key={segment.label}>
          <span className='text-xl font-bold tracking-tight text-(--color-text-tooltip)'>
            {segment.value}
          </span>
          <span className='ml-0.5 text-3xs font-semibold tracking-widest text-secondary-token'>
            {segment.label}
          </span>
        </span>
      ))}
    </div>
  );
}

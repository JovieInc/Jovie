'use client';

/**
 * ReleaseCountdown Component
 *
 * Displays a countdown timer for upcoming releases. Updates every minute
 * to show days, hours, and minutes until release. When the countdown ends,
 * triggers a page refresh to show the released content.
 */

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { releaseInstant } from '@/lib/discography/release-time';
import { CompactCountdown } from './CompactCountdown';

export { getCompactCountdownSegments } from './CompactCountdown';

interface TimeLeft {
  days: number;
  hours: number;
  minutes: number;
  total: number;
}

/**
 * Calculate time remaining until target date.
 * Returns zero-state for invalid or already-past dates.
 */
function getTimeLeft(targetDate: Date): TimeLeft {
  const targetMs = targetDate.getTime();
  // Treat non-finite timestamps (NaN, ±Infinity) as expired to prevent NaN
  // values propagating into the countdown digits.
  if (!Number.isFinite(targetMs)) {
    return { days: 0, hours: 0, minutes: 0, total: 0 };
  }

  const total = targetMs - Date.now();

  if (total <= 0) {
    return { days: 0, hours: 0, minutes: 0, total: 0 };
  }

  const days = Math.floor(total / (1000 * 60 * 60 * 24));
  const hours = Math.floor((total % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((total % (1000 * 60 * 60)) / (1000 * 60));

  return { days, hours, minutes, total };
}

interface ReleaseCountdownProps {
  readonly releaseTimeZone?: string;
  readonly releaseDate: Date;
  /** Compact inline mode: "Launches in 14d 3h 22m" on one line */
  readonly compact?: boolean;
  /** Label shown above the countdown (default: "Launches in") */
  readonly label?: string;
}

const UPDATE_INTERVAL_MS = 60_000;

export function ReleaseCountdown({
  releaseTimeZone,
  releaseDate,
  compact = false,
  label = 'Launches in',
}: ReleaseCountdownProps) {
  const targetMs = releaseTimeZone
    ? releaseInstant(releaseDate, releaseTimeZone).getTime()
    : releaseDate.getTime();
  const router = useRouter();
  // Initialize with null to avoid hydration mismatch (server/client time differences)
  const [timeLeft, setTimeLeft] = useState<TimeLeft | null>(null);
  // Guard to prevent infinite router.refresh() loop when ISR cache returns stale page
  const hasRefreshed = useRef(false);

  useEffect(() => {
    // Compute initial time on client to avoid hydration mismatch
    const initialTimeLeft = getTimeLeft(new Date(targetMs));
    setTimeLeft(initialTimeLeft);

    // Check immediately in case release time passed during SSR/hydration
    if (initialTimeLeft.total <= 0) {
      if (!hasRefreshed.current) {
        hasRefreshed.current = true;
        router.refresh();
      }
      return;
    }

    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const newTimeLeft = getTimeLeft(new Date(targetMs));
      setTimeLeft(newTimeLeft);

      // When countdown ends, refresh the page to show released content
      // This ensures users see the correct UI state without manual refresh
      if (newTimeLeft.total <= 0) {
        if (!hasRefreshed.current) {
          hasRefreshed.current = true;
          router.refresh();
        }
      } else
        timer = setTimeout(
          tick,
          Math.min(UPDATE_INTERVAL_MS, newTimeLeft.total)
        );
    }
    timer = setTimeout(
      tick,
      Math.min(UPDATE_INTERVAL_MS, initialTimeLeft.total)
    );

    return () => clearTimeout(timer);
  }, [targetMs, router]);

  // Defensive synchronous expiry check: if an ISR-cached parent rendered us
  // with a release date already in the past, render nothing immediately
  // instead of waiting for the next interval tick. The `typeof window` guard
  // preserves SSR-safe hydration (server matches the initial null state).
  const isPastNow = typeof window !== 'undefined' && targetMs <= Date.now();

  if (!timeLeft || timeLeft.total <= 0 || isPastNow) {
    return null;
  }

  if (compact) {
    return (
      <div className='flex flex-col items-center gap-1'>
        <time
          dateTime={releaseDate.toISOString().slice(0, 10)}
          className='text-xs text-secondary-token'
        >
          {releaseDate.toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'UTC',
          })}
        </time>
        <CompactCountdown timeLeft={timeLeft} />
      </div>
    );
  }

  return (
    <div className='text-center'>
      <p className='text-xs tracking-widest text-secondary-token'>{label}</p>
      <div className='mt-2 flex items-center justify-center gap-3'>
        {timeLeft.days > 0 && (
          <div className='flex flex-col items-center'>
            <span className='text-2xl font-bold tabular-nums text-(--color-text-tooltip)'>
              {timeLeft.days}
            </span>
            <span className='text-3xs tracking-wider text-secondary-token'>
              {timeLeft.days === 1 ? 'Day' : 'Days'}
            </span>
          </div>
        )}
        <div className='flex flex-col items-center'>
          <span className='text-2xl font-bold tabular-nums text-(--color-text-tooltip)'>
            {timeLeft.hours}
          </span>
          <span className='text-3xs tracking-wider text-secondary-token'>
            {timeLeft.hours === 1 ? 'Hr' : 'Hrs'}
          </span>
        </div>
        <div className='flex flex-col items-center'>
          <span className='text-2xl font-bold tabular-nums text-(--color-text-tooltip)'>
            {timeLeft.minutes}
          </span>
          <span className='text-3xs tracking-wider text-secondary-token'>
            Min
          </span>
        </div>
      </div>
    </div>
  );
}

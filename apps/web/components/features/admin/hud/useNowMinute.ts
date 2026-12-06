'use client';

import { useEffect, useState } from 'react';

/**
 * Minute-resolution display clock for deadline countdowns and escalation
 * badges. It only re-renders; it never reads the inbox (JOV-16598: the Ovie
 * inbox has no polling, its data refreshes on actions, focus and Refresh).
 */
export function useNowMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

'use client';

import { useEffect, useState } from 'react';

/** Seconds before the form offers another code (plan design row 18). */
export const RESEND_COOLDOWN_SECONDS = 30;

/** Counts down to the next send. `sentAt` resumes the wait after a remount. */
export function useResendCooldown(sentAt?: number) {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const cooling = secondsLeft > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(
      () => setSecondsLeft(left => Math.max(0, left - 1)),
      1000
    );
    return () => clearInterval(timer);
  }, [cooling]);
  useEffect(() => {
    if (!sentAt) return;
    const waited = Math.floor((Date.now() - sentAt) / 1000);
    setSecondsLeft(Math.max(0, RESEND_COOLDOWN_SECONDS - waited));
  }, [sentAt]);
  return [secondsLeft, setSecondsLeft] as const;
}

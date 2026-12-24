'use client';

import { useEffect } from 'react';
import { track } from '@/lib/analytics';

/**
 * Sends one analytics event per click on any link or button that carries
 * `data-analytics-event`. Its `data-analytics-source`, when set, is sent as
 * `cta_location`. One delegated listener covers every marketing CTA, so
 * server-rendered CTAs stay server components. It only observes: navigation is
 * never delayed or cancelled, and the event means a click, not a finished
 * download or signup.
 */
export function MarketingClickBeacon() {
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const action = event.target.closest<HTMLElement>(
        '[data-analytics-event]'
      );
      const { analyticsEvent, analyticsSource } = action?.dataset ?? {};
      if (!analyticsEvent) return;
      track(
        analyticsEvent,
        analyticsSource ? { cta_location: analyticsSource } : undefined
      );
    };

    document.addEventListener('click', handleClick, { capture: true });
    return () =>
      document.removeEventListener('click', handleClick, { capture: true });
  }, []);

  return null;
}

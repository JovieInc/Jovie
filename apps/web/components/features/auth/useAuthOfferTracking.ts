// @coverage-via apps/web/tests/unit/auth/AuthShell.test.tsx
'use client';

import { useCallback, useEffect } from 'react';
import { track } from '@/lib/analytics';
import {
  AUTH_OFFER_SHELL_CONTEXT,
  AUTH_OFFER_SHELL_EVENTS,
} from '@/lib/auth/auth-offer-optimization';
import {
  readAuthOfferHandoff,
  resolveAuthOfferSummary,
} from '@/lib/auth/auth-shell-offer';

type ReadableParams = Parameters<typeof readAuthOfferHandoff>[0];

function trackOffer(
  event: (typeof AUTH_OFFER_SHELL_EVENTS)[keyof typeof AUTH_OFFER_SHELL_EVENTS],
  current: NonNullable<ReturnType<typeof readAuthOfferHandoff>>
) {
  track(event, {
    ...AUTH_OFFER_SHELL_CONTEXT,
    plan: current.plan,
    interval: current.interval,
    hasArtist: Boolean(current.artist),
  });
}

/**
 * AuthShell offer telemetry: one exposure per offer link, and the returned
 * callback records an auth start for the offer in the current URL.
 */
export function useAuthOfferTracking(searchParams: ReadableParams) {
  useEffect(() => {
    const current = readAuthOfferHandoff(searchParams);
    if (!current || !resolveAuthOfferSummary({ handoff: current })) return;
    trackOffer(AUTH_OFFER_SHELL_EVENTS.EXPOSURE, current);
  }, [searchParams]);

  return useCallback(() => {
    const current = readAuthOfferHandoff(searchParams);
    if (current) trackOffer(AUTH_OFFER_SHELL_EVENTS.AUTH_STARTED, current);
  }, [searchParams]);
}

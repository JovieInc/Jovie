'use client';

import { useEffect, useRef } from 'react';
import { DEMO_PROFILE_ID } from '@/lib/demo-personas';
import { useTrackingMutation } from '@/lib/queries/useTrackingMutation';
import { useProfileAnalyticsEnabled } from '@/lib/tracking/profile-analytics-context';

export function useTipPageTracking({
  artistHandle,
  mode,
  source,
  enabled = true,
}: {
  artistHandle?: string;
  mode?: string | null;
  source?: string | null;
  enabled?: boolean;
}) {
  const analyticsEnabled = useProfileAnalyticsEnabled() && enabled;
  const trackTip = useTrackingMutation({
    endpoint: '/api/track',
  });
  const trackTipRef = useRef(trackTip);
  useEffect(() => {
    trackTipRef.current = trackTip;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!analyticsEnabled) return;
    if (!artistHandle) return;
    if (mode !== 'pay') return;

    trackTipRef.current.mutate({
      handle: artistHandle,
      linkType: 'tip',
      target: 'tip_page',
      source,
    });
  }, [analyticsEnabled, artistHandle, mode, source]);
}

/**
 * Extract UTM campaign parameters from the current page URL.
 * Returns undefined if no UTM params are present.
 */
function extractUtmParams():
  | {
      source?: string;
      medium?: string;
      campaign?: string;
      content?: string;
      term?: string;
    }
  | undefined {
  const params = new URLSearchParams(globalThis.location.search);
  const source = params.get('utm_source');
  const medium = params.get('utm_medium');
  const campaign = params.get('utm_campaign');
  const content = params.get('utm_content');
  const term = params.get('utm_term');

  if (!source && !medium && !campaign && !content && !term) return undefined;

  const utm: Record<string, string> = {};
  if (source) utm.source = source;
  if (medium) utm.medium = medium;
  if (campaign) utm.campaign = campaign;
  if (content) utm.content = content;
  if (term) utm.term = term;
  return utm;
}

export function useProfileVisitTracking(
  artistId?: string,
  trackingToken?: string,
  enabled = true
) {
  const analyticsEnabled = useProfileAnalyticsEnabled() && enabled;
  const trackVisit = useTrackingMutation({
    endpoint: '/api/audience/visit',
  });
  const trackVisitRef = useRef(trackVisit);
  useEffect(() => {
    trackVisitRef.current = trackVisit;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!analyticsEnabled) return;
    if (!artistId) return;
    // Demo previews have no backing profile row — the visit endpoints reject
    // demo-profile with 400 and real visits would pollute audience analytics
    // (JOV-4932).
    if (artistId === DEMO_PROFILE_ID) return;
    if (process.env.NEXT_PUBLIC_CI === 'true') return;
    if (process.env.NEXT_PUBLIC_DEMO_RECORDING === '1') return;
    let cancelled = false;
    const profileId = artistId;

    const utmParams = extractUtmParams();
    const referrer = document.referrer || undefined;

    function fireVisit(token?: string) {
      if (cancelled) return;
      trackVisitRef.current.mutate({
        profileId: artistId,
        referrer,
        ...(utmParams && { utmParams }),
        ...(token && { trackingToken: token }),
      });
    }

    if (trackingToken) {
      // Token already provided by the server render — fire immediately.
      fireVisit(trackingToken);
    } else {
      // No token yet. Send the beacon NOW so fast bounces / slow mobile
      // connections don't lose the view, and asynchronously try to attach a
      // signed token afterwards (best-effort enrichment).
      fireVisit();
      void (async () => {
        try {
          const response = await fetch(
            `/api/audience/visit-token?profileId=${encodeURIComponent(profileId)}`,
            { cache: 'no-store' }
          );
          await response.json().catch(() => null);
        } catch {
          // best-effort
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [analyticsEnabled, artistId, trackingToken]);
}

export function usePopstateReset(callback: () => void) {
  useEffect(() => {
    const handlePopState = () => callback();
    globalThis.addEventListener('popstate', handlePopState);
    return () => globalThis.removeEventListener('popstate', handlePopState);
  }, [callback]);
}

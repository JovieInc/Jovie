import { postJsonBeacon } from './json-beacon';
import { visitUtmParams } from './visit-utm';

export interface SmartLinkTracking {
  readonly smartLinkViewId?: string;
  readonly contentType: 'release' | 'track';
  readonly contentId: string;
  readonly smartLinkSlug?: string | null;
}

export function trackSmartLinkTap(
  handle: string | null,
  tracking: SmartLinkTracking | undefined,
  provider: string,
  source: 'link' | 'redirect' | 'preferred_dsp',
  searchParams = new URLSearchParams(globalThis.location.search)
) {
  if (
    (!handle && !tracking?.smartLinkViewId) ||
    !tracking?.contentId ||
    !tracking.contentType
  )
    return;
  postJsonBeacon(
    '/api/track',
    {
      handle,
      smartLinkViewId: tracking.smartLinkViewId,
      linkType: 'listen',
      target: provider,
      source,
      context: {
        contentType: tracking.contentType,
        contentId: tracking.contentId,
        provider,
        smartLinkSlug: tracking.smartLinkSlug ?? undefined,
        smartLinkPath: globalThis.location.pathname,
      },
      utmParams: visitUtmParams(searchParams),
    },
    () => {}
  );
}

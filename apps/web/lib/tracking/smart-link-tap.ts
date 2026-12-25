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
      // The fragment stays out of HTTP logs and outbound DSP query strings.
      smartLinkViewId:
        tracking.smartLinkViewId ??
        (source === 'link'
          ? /^#link-view=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.exec(
              globalThis.location.hash
            )?.[1]
          : undefined),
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

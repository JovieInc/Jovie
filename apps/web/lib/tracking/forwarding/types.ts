/**
 * Pixel Forwarding Types
 *
 * Shared types for server-side pixel forwarding to ad platforms.
 */

import type { CreatorPixel, PixelEvent } from '@/lib/db/schema/pixels';
import {
  toRecordedAddress,
  toRecordedReferrer,
} from '@/lib/privacy/recorded-address';

/**
 * Result of a forwarding attempt to a single platform.
 * Platform can be:
 * - 'facebook', 'google', 'tiktok': Creator's own pixels
 * - 'jovie_facebook', 'jovie_google', 'jovie_tiktok': Jovie's marketing pixels
 * - 'skipped': Event was skipped (no consent, no platforms configured)
 */
export interface ForwardingResult {
  platform:
    | 'facebook'
    | 'google'
    | 'tiktok'
    | 'jovie_facebook'
    | 'jovie_google'
    | 'jovie_tiktok'
    | 'skipped';
  success: boolean;
  error?: string;
  responseId?: string;
}

/**
 * Normalized event data for forwarding
 */
export interface NormalizedEvent {
  eventId: string;
  eventType:
    | 'page_view'
    | 'link_click'
    | 'form_submit'
    | 'scroll_depth'
    | 'subscribe'
    | 'tip_page_view'
    | 'tip_intent';
  eventTime: number; // Unix timestamp in seconds
  sourceUrl: string;
  referrer?: string;

  // User data
  // Raw IP is required for Facebook CAPI and TikTok Events API matching
  clientIp?: string; // Raw IP for ad platform forwarding
  ipHash: string; // Hashed IP for analytics/deduplication
  userAgent?: string;

  // UTM parameters
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;

  // Event-specific data
  linkId?: string;
  linkUrl?: string;
  formType?: string;

  // Tip-specific data
  tipAmount?: number;
  tipMethod?: string;

  // Hashed PII for improved ad platform matching (SHA-256 hex)
  hashedEmail?: string;
  hashedPhone?: string;
}

/**
 * Config for forwarding to a specific platform
 */
export interface PlatformConfig {
  pixelId: string;
  accessToken: string;
  enabled: boolean;
}

const DEFAULT_TIMEOUT_MS = 10_000; // 10 seconds

/**
 * Shared fetch-with-timeout helper for all platform forwarders.
 * Returns the Response or throws on timeout/network error.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Build a failed ForwardingResult from an error.
 */
export function forwardingError(
  platform: ForwardingResult['platform'],
  error: unknown
): ForwardingResult {
  return {
    platform,
    success: false,
    error: error instanceof Error ? error.message : 'Unknown error',
  };
}

/**
 * Transforms a PixelEvent database record into a normalized format suitable for
 * forwarding to advertising platforms (e.g. Facebook, Google, TikTok).
 *
 * @param event PixelEvent record from the database, including event metadata and eventData.
 * @returns A NormalizedEvent object containing standardized fields used by the
 *          pixel forwarding logic.
 */
export function normalizeEvent(event: PixelEvent): NormalizedEvent {
  const eventData = event.eventData as Record<string, unknown> | null;

  return {
    eventId: event.id,
    eventType: event.eventType as NormalizedEvent['eventType'],
    eventTime: Math.floor(event.createdAt.getTime() / 1000),
    // Rows stored before addresses were cleaned can still be retried.
    sourceUrl:
      toRecordedAddress(eventData?.pageUrl as string | undefined, {
        keepAdClickIds: true,
      }) ?? '',
    referrer: toRecordedReferrer(eventData?.referrer as string | undefined),
    clientIp: event.clientIp || undefined,
    ipHash: event.ipHash || '',
    userAgent: event.userAgent || undefined,
    utmSource: (eventData?.utmSource as string) || undefined,
    utmMedium: (eventData?.utmMedium as string) || undefined,
    utmCampaign: (eventData?.utmCampaign as string) || undefined,
    linkId: (eventData?.linkId as string) || undefined,
    linkUrl: (eventData?.linkUrl as string) || undefined,
    formType: (eventData?.formType as string) || undefined,
    tipAmount: (eventData?.tipAmount as number) || undefined,
    tipMethod: (eventData?.tipMethod as string) || undefined,
  };
}

/**
 * Extract enabled platform configurations from a CreatorPixel record.
 *
 * For each supported platform (facebook, google, tiktok), this function checks
 * that the platform has all required credentials configured and is marked as
 * enabled on the CreatorPixel. If so, it returns a {@link PlatformConfig}
 * object for that platform; otherwise, the corresponding entry is `null`.
 */
export function extractPlatformConfigs(config: CreatorPixel): {
  facebook: PlatformConfig | null;
  google: PlatformConfig | null;
  tiktok: PlatformConfig | null;
} {
  return {
    facebook:
      config.facebookPixelId &&
      config.facebookAccessToken &&
      config.facebookEnabled
        ? {
            pixelId: config.facebookPixelId,
            accessToken: config.facebookAccessToken,
            enabled: config.facebookEnabled,
          }
        : null,
    google:
      config.googleMeasurementId &&
      config.googleApiSecret &&
      config.googleEnabled
        ? {
            pixelId: config.googleMeasurementId,
            accessToken: config.googleApiSecret,
            enabled: config.googleEnabled,
          }
        : null,
    tiktok:
      config.tiktokPixelId && config.tiktokAccessToken && config.tiktokEnabled
        ? {
            pixelId: config.tiktokPixelId,
            accessToken: config.tiktokAccessToken,
            enabled: config.tiktokEnabled,
          }
        : null,
  };
}

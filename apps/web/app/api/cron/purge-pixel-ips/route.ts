import { NextResponse } from 'next/server';
import { verifyCronRequest } from '@/lib/cron/auth';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { purgeOldPixelIps } from '@/lib/privacy/pixel-ip-purge.server';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Purge raw IP addresses from pixel events after 48 hours.
 *
 * Raw IPs are only needed for ad platform forwarding (Facebook CAPI, TikTok Events API).
 * After 48 hours, forwarding is long complete and the raw IP is no longer needed.
 * The hashed IP (ip_hash) is retained for analytics and deduplication.
 *
 * Not scheduled on its own: `/api/cron/daily-maintenance` runs the same purge
 * every day. This route stays as an admin escape hatch.
 */
export async function GET(request: Request) {
  const authError = verifyCronRequest(request, {
    route: '/api/cron/purge-pixel-ips',
  });
  if (authError) return authError;

  const startTime = Date.now();

  try {
    const { purged: purgedCount } = await purgeOldPixelIps();
    const durationMs = Date.now() - startTime;

    logger.info('[purge-pixel-ips] Purge complete', {
      purgedCount,
      durationMs,
    });

    return NextResponse.json(
      {
        success: true,
        purgedCount,
        durationMs,
        timestamp: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    const durationMs = Date.now() - startTime;

    logger.error('[purge-pixel-ips] Purge failed:', error);
    await captureError('Pixel IP purge cron failed', error, {
      route: '/api/cron/purge-pixel-ips',
      method: 'GET',
    });

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Purge failed',
        durationMs,
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

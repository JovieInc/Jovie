import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { authorizeHud } from '@/lib/auth/hud';
import { captureError } from '@/lib/error-tracking';
import { ServerFetchTimeoutError } from '@/lib/http/server-fetch';
import { buildDegradedHudMetrics, getHudMetrics } from '@/lib/hud/metrics';
import { logger } from '@/lib/utils/logger';
import type { HudAccessMode } from '@/types/hud';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

// Individual upstream timeouts reset on each page. Share one deadline across
// access checks and the entire metrics fan-out, leaving time to serialize.
const HUD_REQUEST_BUDGET_MS = 20_000;

export async function GET(request: NextRequest) {
  let accessMode: HudAccessMode | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new ServerFetchTimeoutError(
          'HUD request deadline exceeded',
          HUD_REQUEST_BUDGET_MS,
          accessMode ? 'HUD metrics aggregation' : 'HUD authorization'
        )
      );
    }, HUD_REQUEST_BUDGET_MS);
  });

  try {
    const kioskToken = request.nextUrl.searchParams.get('kiosk');
    const auth = await Promise.race([authorizeHud(kioskToken), deadline]);

    if (!auth.ok) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    accessMode = auth.mode;
    const metrics = await Promise.race([getHudMetrics(auth.mode), deadline]);
    return NextResponse.json(metrics, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ServerFetchTimeoutError) {
      if (!accessMode) {
        logger.warn('HUD authorization timed out', { context: error.context });
        return NextResponse.json(
          { error: 'Unable to verify HUD access' },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }
      logger.warn('HUD metrics route timed out; returning degraded payload', {
        route: '/api/hud/metrics',
        context: error.context,
        timeoutMs: error.timeoutMs,
      });
      const metrics = buildDegradedHudMetrics(accessMode, {
        context: error.context,
        timeoutMs: error.timeoutMs,
      });
      return NextResponse.json(metrics, { headers: NO_STORE_HEADERS });
    }

    // Reporting must fit the same deadline as the failed read.
    await Promise.race([
      captureError('HUD metrics route failed', error, {
        route: '/api/hud/metrics',
      }),
      deadline,
    ]).catch(() => undefined);
    logger.error('Error in HUD metrics API:', error);
    return NextResponse.json(
      { error: 'Failed to load HUD metrics' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  } finally {
    clearTimeout(timer);
  }
}

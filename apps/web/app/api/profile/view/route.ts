import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isCountedOrigin } from '@/lib/analytics/counted-origin';
import { shouldExcludeSelfByHandle } from '@/lib/analytics/self-exclusion';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { createRateLimitHeaders, publicProfileLimiter } from '@/lib/rate-limit';
import { incrementProfileViews } from '@/lib/services/profile';
import { detectBot, recordAnonymousBotMetric } from '@/lib/utils/bot-detection';
import { extractClientIP } from '@/lib/utils/ip-extraction';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Handles are the canonical 3-24 char, lowercase-letters/digits/hyphens slug
 * used as the primary key for public profiles (see `onboarding.handleSchema`).
 *
 * We accept mixed case here for API ergonomics and normalize to lowercase
 * before any downstream use (Redis key, rate-limit key, DB lookup), but we
 * reject anything outside the canonical character class to prevent:
 *   - Redis keyspace pollution via attacker-supplied bytes (`profile:views:${x}`)
 *   - Per-handle rate-limit key pollution (`${handle}:${ip}`)
 *   - Wasted DB lookups for handles that can never exist in `usernameNormalized`
 *
 * The prior `min(1).max(100)` on `z.string()` allowed arbitrary payloads
 * (unicode, control chars, injection probes, path traversal) to reach Redis
 * and the rate limiter.
 */
const HANDLE_PATTERN = /^[a-z0-9-]{3,24}$/;

const viewSchema = z.object({
  handle: z
    .string()
    // Cap the input length before the .toLowerCase() transform to avoid
    // allocating a lowercased copy of an attacker-supplied body at the
    // framework body-size ceiling (~4 MB). The regex would reject it at
    // position 25 regardless, but making the cap explicit documents intent
    // and saves the wasted allocation.
    .max(24)
    .transform(value => value.toLowerCase())
    .pipe(z.string().regex(HANDLE_PATTERN)),
});

type ViewPayload = z.infer<typeof viewSchema>;

export async function POST(request: NextRequest) {
  try {
    const clientIP = extractClientIP(request.headers);

    // Reject known automated traffic before consuming a durable Redis command.
    const botResult = detectBot(request, '/api/profile/view');
    if (botResult.isBot) {
      recordAnonymousBotMetric(botResult, 'profile_view');
      return NextResponse.json(
        { success: true, filtered: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (!isCountedOrigin(request)) {
      return NextResponse.json(
        { success: true, filtered: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Atomically check-and-decrement to avoid TOCTOU race between getStatus + limit
    const rateLimitResult = await publicProfileLimiter.limit(clientIP);

    if (!rateLimitResult.success) {
      // Profile view tracking is best-effort. If we are rate-limited, return a
      // silent success so browsers do not surface noisy console errors.
      return new NextResponse(null, {
        status: 204,
        headers: {
          ...NO_STORE_HEADERS,
          ...createRateLimitHeaders(rateLimitResult),
        },
      });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsed = viewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', details: parsed.error.flatten() },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { handle } = parsed.data satisfies ViewPayload;

    // Per-handle rate limit: prevent a single IP from inflating views on one profile
    const handleIpKey = `${handle}:${clientIP}`;
    const handleResult = await publicProfileLimiter.limit(handleIpKey);
    if (!handleResult.success) {
      // Silently succeed — don't reveal per-handle limiting, just skip the increment
      return NextResponse.json(
        { success: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    // Exclude authenticated owner self-views from profile view counts
    if (await shouldExcludeSelfByHandle(handle)) {
      return NextResponse.json(
        { success: true, filtered: true },
        { headers: NO_STORE_HEADERS }
      );
    }

    try {
      await incrementProfileViews(handle);
      // Same bot, rate-limit, and self-view filters as the view counter.
      await recordFunnelStep({ funnel: 'fan_subscribe', step: 'profile_view' });
    } catch (error) {
      // View counting is non-critical — log the failure but return 200.
      // Returning 500 for a view counter failure creates unnecessary Sentry noise
      // and degrades the client experience (JOVIE-WEB-DZ).
      await captureError('Profile view recording failed', error, {
        route: '/api/profile/view',
        method: 'POST',
        handle,
      });
    }

    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    // This outer catch handles validation/rate-limit errors, not view counting
    await captureError('Profile view request failed', error, {
      route: '/api/profile/view',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Failed to record view' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

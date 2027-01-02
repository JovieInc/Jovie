/**
 * Bot Detection Utilities with Anti-Cloaking Compliance
 * Conservative bot detection to avoid anti-cloaking penalties
 */

import * as Sentry from '@sentry/nextjs';
import { NextRequest } from 'next/server';
import {
  classifyVisitor,
  type VisitorKind,
} from '@/lib/acquisition/synthetic-traffic';

export { isMetaCrawlerUserAgent } from '@/lib/acquisition/synthetic-traffic';

export interface BotDetectionResult {
  isBot: boolean;
  isMeta: boolean;
  reason: string;
  shouldBlock: boolean;
  userAgent: string;
  visitor?: VisitorKind;
}

export interface DetectBotOptions {
  readonly userAgent?: string | null;

  readonly memberVisits?: number;
  readonly memberConversions?: number;
}

export type AnonymousBotSurface =
  | 'profile_view'
  | 'pixel'
  | 'audience_click'
  | 'audience_visit'
  | 'redirect'
  | 'other';

/** Minimum visits before the high-velocity zero-click heuristic applies. */
export const VELOCITY_BOT_MIN_VISITS = 40;

/** Maximum conversions allowed for the high-velocity zero-click heuristic. */
export const VELOCITY_BOT_MAX_CONVERSIONS = 0;

export function recordAnonymousBotMetric(
  result: Pick<BotDetectionResult, 'isBot' | 'reason' | 'shouldBlock'>,
  surface: AnonymousBotSurface
): void {
  if (!result.isBot) return;

  if (!('metrics' in Sentry)) return;
  // Sentry's metrics SDK aggregates counter samples while preserving every
  // increment. Closed attributes prevent spoofed headers/routes from creating
  // high-cardinality telemetry or process-local counts that disappear on freeze.
  (Sentry.metrics as typeof Sentry.metrics | undefined)?.count(
    'anonymous.bot_detected',
    1,
    {
      attributes: {
        reason: result.reason,
        blocked: result.shouldBlock,
        surface,
      },
    }
  );
}

export function isHighVelocityZeroClickBot(
  visits: number,
  conversions: number
): boolean {
  return (
    visits >= VELOCITY_BOT_MIN_VISITS &&
    conversions <= VELOCITY_BOT_MAX_CONVERSIONS
  );
}

/**
 * Detects if request is from a bot with anti-cloaking considerations
 */
export function detectBot(
  request: NextRequest,
  endpoint?: string,
  options: DetectBotOptions = {}
): BotDetectionResult {
  const userAgent =
    options.userAgent ?? (request.headers.get('user-agent') || '');

  const result = classifyVisitor(
    request.headers,
    userAgent,
    options.memberVisits !== undefined &&
      options.memberConversions !== undefined &&
      isHighVelocityZeroClickBot(
        options.memberVisits,
        options.memberConversions
      )
  );
  return {
    isBot: result.visitor === 'machine',
    visitor: result.visitor,
    reason: result.reason,
    isMeta: result.isMeta,
    userAgent,
    shouldBlock:
      result.reason === 'Meta crawler detected' &&
      Boolean(
        endpoint?.includes('/api/link/') || endpoint?.includes('/api/sign/')
      ),
  };
}

/**
 * Logs bot detection for monitoring
 */
export async function logBotDetection(
  ip: string,
  userAgent: string,
  reason: string,
  endpoint: string,
  blocked: boolean
): Promise<void> {
  // Bot detection logging via Sentry breadcrumbs
  Sentry.addBreadcrumb({
    category: 'bot-detection',
    message: `Bot detection: ${reason}`,
    level: blocked ? 'warning' : 'info',
    data: { ip, reason, blocked, endpoint },
  });
}

/**
 * Generates anti-cloaking safe error responses
 */
export function createBotResponse(status: number = 204): Response {
  // Return consistent responses to avoid cloaking detection
  if (status === 404) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      },
    });
  }

  return new Response(null, {
    status: 204,
    headers: {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}

/**
 * Gets appropriate response headers for different client types
 */
export function getBotSafeHeaders(isBot: boolean): Record<string, string> {
  const baseHeaders = {
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    'X-Robots-Tag': 'noindex, nofollow, nosnippet, noarchive',
  };

  if (isBot) {
    return {
      ...baseHeaders,
      'Referrer-Policy': 'no-referrer',
    };
  }

  return baseHeaders;
}

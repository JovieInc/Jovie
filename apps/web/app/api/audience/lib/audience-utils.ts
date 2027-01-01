import { createHash } from 'node:crypto';
import {
  meetsVisitThreshold,
  readProfileVisits,
} from '@/lib/audience/profile-visits';

const ACTION_WEIGHTS: Record<string, number> = {
  listen: 3,
  social: 2,
  tip: 4,
  other: 1,
};

export function maskIpAddress(ip?: string | null): string {
  if (!ip) return 'unknown_ip';

  if (ip.includes(':')) {
    return ip
      .split(':')
      .slice(0, 4)
      .map(segment => segment || '0')
      .join(':');
  }

  const parts = ip.split('.');
  if (parts.length >= 3) {
    return `${parts.slice(0, 3).join('.')}.0`;
  }

  return ip;
}

export function createFingerprint(
  ip?: string | null,
  userAgent?: string | null
) {
  const maskedIp = maskIpAddress(ip);
  const ua = (userAgent || 'unknown_ua').slice(0, 128);
  const hash = createHash('sha256');
  hash.update(`${maskedIp}|${ua}`);
  return hash.digest('hex');
}

export function deriveIntentLevel(count: number | null, actionCount: number) {
  const visits = readProfileVisits(count);
  if (meetsVisitThreshold(visits, 'frequent') || actionCount >= 2) {
    return 'high' as const;
  }
  if (meetsVisitThreshold(visits, 'returning') || actionCount === 1) {
    return 'medium' as const;
  }
  return 'low' as const;
}

export function getActionWeight(linkType?: string) {
  return ACTION_WEIGHTS[linkType ?? 'other'] ?? 1;
}

export function trafficTags(result: {
  isBot: boolean;
  visitor?: string;
}): string[] {
  if (result.isBot) return ['bot'];
  return result.visitor === 'unsure' ? ['unsure'] : [];
}

export function resolveAudienceIntent(
  level: ReturnType<typeof deriveIntentLevel>,
  tags: readonly string[]
) {
  return level === 'high' && tags.includes('unsure') ? 'medium' : level;
}

export function trimHistory<T>(items: T[], maxItems = 3) {
  return items.slice(0, maxItems);
}

// Bot tags are intentionally sticky so later mixed traffic from the same
// fingerprint does not start contributing to "clean" analytics again.
export function mergeAudienceTags(
  currentTags: string[] | null | undefined,
  incomingTags: string[]
) {
  if (incomingTags.length === 0) {
    return Array.isArray(currentTags) ? currentTags : [];
  }

  return Array.from(
    new Set([
      ...(Array.isArray(currentTags) ? currentTags : []),
      ...incomingTags,
    ])
  );
}

/**
 * Hash an IP address for privacy-compliant storage.
 * Uses SHA-256 with a daily salt to prevent rainbow table attacks
 * while still allowing same-day deduplication.
 */
export function hashIpAddress(ip?: string | null): string | null {
  if (!ip) return null;

  // Daily salt based on UTC date - allows same-day deduplication
  const dailySalt = new Date().toISOString().split('T')[0];
  const hash = createHash('sha256');
  hash.update(`${dailySalt}:${ip}`);
  return hash.digest('hex');
}

export function inferDeviceType(
  userAgent: string | null
): 'mobile' | 'desktop' | 'tablet' | 'unknown' {
  if (!userAgent) return 'unknown';
  const ua = userAgent.toLowerCase();
  if (ua.includes('ipad') || ua.includes('tablet')) return 'tablet';
  if (ua.includes('mobi') || ua.includes('iphone') || ua.includes('android')) {
    return 'mobile';
  }
  return 'desktop';
}

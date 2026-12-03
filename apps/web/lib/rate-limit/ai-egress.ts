import type { RateLimitConfig } from './types';

/**
 * Published outbound ranges of AI platforms that call MCP servers on behalf of
 * many users at once. Every user of a platform shares these addresses, so a
 * per-IP limit would let a handful of users exhaust it for everyone.
 *
 * Anthropic: https://platform.claude.com/docs/en/api/ip-addresses ("outbound
 * requests, for example when making MCP tool calls to external servers").
 */
const AI_PLATFORM_EGRESS: ReadonlyArray<{
  platform: string;
  cidrs: readonly string[];
}> = [{ platform: 'anthropic', cidrs: ['160.79.104.0/21', '153.61.208.0/20'] }];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

function inCidr(ip: number, cidr: string): boolean {
  const [base, bits] = cidr.split('/');
  const network = ipv4ToInt(base ?? '');
  const size = 2 ** (32 - Number(bits));
  return network !== null && ip >= network && ip < network + size;
}

/** Returns the AI platform whose published egress range holds this IP. */
export function aiPlatformEgress(ip: string): string | null {
  const value = ipv4ToInt(ip.replace(/^::ffff:/i, ''));
  if (value === null) return null;
  for (const { platform, cidrs } of AI_PLATFORM_EGRESS) {
    if (cidrs.some(cidr => inCidr(value, cidr))) return platform;
  }
  return null;
}

/**
 * One shared budget per AI platform for the anonymous music MCP: 600 requests
 * a minute (10/s) across all of that platform's users, six times the per-IP
 * budget, and still a fixed ceiling on upstream provider calls.
 */
export const MUSIC_MCP_AI_EGRESS_CONFIG = {
  name: 'Public music MCP (AI platform egress)',
  limit: 600,
  window: '1 m',
  prefix: 'public:music-mcp:ai-egress',
  analytics: false,
  algorithm: 'fixed-window',
  trafficClass: 'anonymous',
  requireRedis: true,
} satisfies RateLimitConfig;

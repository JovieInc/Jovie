import type { RateLimitConfig } from './types';

/**
 * Public anonymous abuse budgets that must stay durable (SEC-04).
 * Callers may still soft-drop on outage; the limiter itself must not
 * fall back to per-instance memory.
 */
export const PUBLIC_ANONYMOUS_RATE_LIMITERS = {
  /**
   * Acquisition capture: 120 requests per hour per IP. This accommodates
   * first-load, consent-change, and funnel-navigation writes on shared networks.
   */
  acquisitionCaptureIp: {
    name: 'Acquisition Capture (IP)',
    limit: 120,
    window: '1 h',
    prefix: 'public:acquisition-capture:ip',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'anonymous',
    requireRedis: true,
  } satisfies RateLimitConfig,

  /**
   * Global acquisition write ceiling: 10,000 requests per day. Keyed by a
   * route constant so distributed fresh-UUID floods cannot create unbounded
   * journeys or funnel stages.
   */
  acquisitionCaptureGlobal: {
    name: 'Acquisition Capture (Global)',
    limit: 10_000,
    window: '1 d',
    prefix: 'public:acquisition-capture:global',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'anonymous',
    requireRedis: true,
  } satisfies RateLimitConfig,

  /** Handle check: 30 checks per minute per IP — fail-closed (enumeration). */
  handleCheck: {
    name: 'Handle Check',
    limit: 30,
    window: '1 m',
    prefix: 'handle_check',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'anonymous',
    requireRedis: true,
  } satisfies RateLimitConfig,

  /**
   * Public profile capture dismissal reads/writes: 20 requests per minute per
   * IP. Keep this isolated from the general API bucket so unrelated same-origin
   * traffic cannot suppress a conversion control on a healthy profile page.
   */
  publicProfileCaptureDismissal: {
    name: 'Public Profile Capture Dismissal',
    limit: 20,
    window: '1 m',
    prefix: 'public:profile:capture-dismissal',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'anonymous',
    requireRedis: true,
  } satisfies RateLimitConfig,

  /**
   * Primary Action Card telemetry: 40 events per minute per IP. Together with
   * capture dismissal this preserves the former aggregate 60/minute public
   * profile budget while preventing unrelated general API calls from consuming
   * either endpoint's durable Redis bucket.
   */
  publicProfilePacEvent: {
    name: 'Public Profile PAC Event',
    limit: 40,
    window: '1 m',
    prefix: 'public:profile:pac-event',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'anonymous',
    requireRedis: true,
  } satisfies RateLimitConfig,

  /** Library drop passphrase unlocks: 10/10min per IP+drop; fail-closed. */
  libraryDropUnlock: {
    name: 'Library Drop Unlock',
    limit: 10,
    window: '10 m',
    prefix: 'public:library-drop-unlock',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'anonymous',
    requireRedis: true,
  } satisfies RateLimitConfig,
};

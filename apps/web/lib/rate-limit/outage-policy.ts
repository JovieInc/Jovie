/** Redis outage inventory. Tests pin completeness and requireRedis. */

import type { RateLimiterName } from './config';
import type { RateLimitConfig } from './types';

/** Any limiter map keyed like RATE_LIMITERS (tests pass mutated copies). */
type RateLimiterConfigMap = Readonly<Record<RateLimiterName, RateLimitConfig>>;

export type RedisOutageClass = 'mandatory' | 'advisory' | 'optional' | 'local';
export type RedisCallerUnavailableAction = 'deny' | 'allow' | 'drop';

export interface RedisLimiterOutagePolicy {
  readonly class: RedisOutageClass;
  readonly callerOnUnavailable: RedisCallerUnavailableAction;
  readonly quotaContribution: 'sliding-window' | 'fixed-window' | 'none';
}

const mandatoryDeny = {
  class: 'mandatory',
  callerOnUnavailable: 'deny',
  quotaContribution: 'sliding-window',
} as const satisfies RedisLimiterOutagePolicy;

const mandatoryDenyFixed = {
  class: 'mandatory',
  callerOnUnavailable: 'deny',
  quotaContribution: 'fixed-window',
} as const satisfies RedisLimiterOutagePolicy;

const advisoryAllow = {
  class: 'advisory',
  callerOnUnavailable: 'allow',
  quotaContribution: 'fixed-window',
} as const satisfies RedisLimiterOutagePolicy;

const advisoryDeny = {
  class: 'advisory',
  callerOnUnavailable: 'deny',
  quotaContribution: 'sliding-window',
} as const satisfies RedisLimiterOutagePolicy;

const advisoryDenyFixed = {
  class: 'advisory',
  callerOnUnavailable: 'deny',
  quotaContribution: 'fixed-window',
} as const satisfies RedisLimiterOutagePolicy;

const optionalDrop = {
  class: 'optional',
  callerOnUnavailable: 'drop',
  quotaContribution: 'fixed-window',
} as const satisfies RedisLimiterOutagePolicy;

const localOnly = {
  class: 'local',
  callerOnUnavailable: 'deny',
  quotaContribution: 'none',
} as const satisfies RedisLimiterOutagePolicy;

/** One entry per RATE_LIMITERS key. Mandatory except MusicBrainz must set requireRedis. */
export const RATE_LIMIT_OUTAGE_POLICY = {
  albumArtGeneration: mandatoryDeny,
  albumArtGenerationBurst: mandatoryDeny,
  albumArtGenerationGlobal: mandatoryDeny,
  teleprompterUploadUser: mandatoryDenyFixed,
  teleprompterUploadIp: mandatoryDenyFixed,
  // Per-account spend budgets (JOV-17313): fail closed like album art.
  userPaidEnrichment: mandatoryDeny,
  aiChatVoicePromo: mandatoryDeny,
  aiChatVoicePromoBurst: mandatoryDeny,
  aiChatRetouch: mandatoryDeny,
  aiChatRetouchBurst: mandatoryDeny,
  kitShotAttempts: mandatoryDeny,
  kitShotAttemptsGlobal: mandatoryDeny,
  youtubeThumbnailPreviewBurst: mandatoryDenyFixed,
  youtubeThumbnailPreviewCooldown: mandatoryDenyFixed,
  youtubeThumbnailPreviewVisitor: mandatoryDenyFixed,
  youtubeThumbnailPreviewChannel: mandatoryDenyFixed,
  paymentIntent: mandatoryDeny,
  tipCheckout: mandatoryDeny,
  merchCheckout: mandatoryDeny,
  aiChatWeeklyFree: mandatoryDeny,
  aiChatWeeklyTrial: mandatoryDeny,
  aiChatWeeklyPro: mandatoryDeny,
  aiChatWeeklyMax: mandatoryDeny,
  onboarding: mandatoryDenyFixed,
  acquisitionCaptureIp: mandatoryDenyFixed,
  acquisitionCaptureGlobal: mandatoryDenyFixed,
  anonymousOnboardingChatIp: mandatoryDenyFixed,
  anonymousOnboardingChatAsn: mandatoryDenyFixed,
  // Fail-open /start unverified budgets: an outage denies (retryable check).
  anonymousOnboardingChatUnverifiedIp: mandatoryDenyFixed,
  anonymousOnboardingChatUnverifiedGlobal: mandatoryDenyFixed,
  syntheticPassageToken: mandatoryDenyFixed,
  anonymousOnboardingChatSession: mandatoryDenyFixed,
  anonymousOnboardingChatFirstTouch: mandatoryDenyFixed,
  adminImpersonate: mandatoryDeny,
  deployPromote: mandatoryDeny,
  accountDelete: mandatoryDeny,
  publicArtistApi: mandatoryDenyFixed,
  agentCreatorLookup: mandatoryDenyFixed,
  agentProfileCreate: mandatoryDenyFixed,
  agentWriteGlobal: mandatoryDenyFixed,
  // Degrade, not die: POST /api/links falls back to a per-instance memory
  // limit; the anonymous monthly quota still holds atomically in Postgres.
  smartLinkCreate: advisoryAllow,
  smartLinkCreateGlobal: advisoryAllow,
  general: mandatoryDenyFixed,
  changelogSubscribe: mandatoryDenyFixed,
  waitlistJoin: mandatoryDenyFixed,
  musicBrainzLookup: mandatoryDeny,

  claimTokenAccess: advisoryAllow,
  // Token-gated surface: deny on outage rather than hand brute force a fresh
  // per-instance memory budget for the DB-backed token oracle.
  investorPortalToken: mandatoryDenyFixed,
  libraryAssetShareAccess: advisoryAllow,
  // Password-gated surfaces: deny on outage rather than leak or hand brute
  // force a fresh per-instance memory budget.
  riderPublicAccess: mandatoryDenyFixed,
  riderUnlock: mandatoryDenyFixed,
  libraryDropUnlock: mandatoryDenyFixed,
  publicClick: advisoryAllow,
  aiChat: advisoryAllow,
  avatarUpload: advisoryDeny,
  artworkUpload: advisoryDeny,
  userUploads: advisoryDeny,
  userAiGeneration: advisoryDeny,
  adminCostRoutes: advisoryDeny,
  api: mandatoryDenyFixed,
  // Enumeration surface: durable Redis + deny on outage (SEC-04).
  handleCheck: mandatoryDenyFixed,
  dashboardLinks: advisoryDenyFixed,
  headerSearch: advisoryDenyFixed,
  adminFitScores: advisoryDeny,
  adminOutreach: advisoryDeny,
  adminCreatorIngest: advisoryDeny,
  publicProfile: advisoryAllow,
  publicVisit: advisoryAllow,
  spotifySearch: advisoryDenyFixed,
  spotifySearchApi: mandatoryDenyFixed,
  spotifyClaim: advisoryDeny,
  spotifyRefresh: advisoryDeny,
  appleMusicLookup: advisoryDeny,
  appleMusicSearch: mandatoryDenyFixed,
  appleMusicBulkIsrc: advisoryDeny,
  deezerLookup: advisoryDeny,
  dspDiscovery: advisoryDeny,
  dspEnrichment: advisoryDeny,
  isrcRescan: advisoryDeny,
  appleMusicRescanFree: advisoryDeny,
  appleMusicRescanPaid: advisoryDeny,
  releaseRefreshFree: advisoryDeny,
  releaseRefreshPaid: advisoryDeny,
  bandsintownSync: advisoryDeny,
  wrapLink: advisoryDeny,
  wrapLinkAnonymous: mandatoryDenyFixed,
  accountExport: advisoryDeny,
  accountEmail: advisoryDeny,
  verificationRequest: advisoryDeny,
  bioImportFromUrl: advisoryDeny,
  bioImportFromUrlHourly: advisoryDeny,
  inspectPressSource: advisoryDeny,
  inspectPressSourceHourly: advisoryDeny,

  navigationTelemetry: optionalDrop,
  // Durable Redis (requireRedis) + caller drop on outage — never memory
  // fallback and never mislabel an outage as quota 429 (SEC-04).
  trackingClicks: optionalDrop,
  trackingVisits: optionalDrop,
  trackingIpClicks: optionalDrop,
  trackingIpVisits: optionalDrop,
  publicProfileCaptureDismissal: optionalDrop,
  publicProfilePacEvent: optionalDrop,

  health: localOnly,
  spotifyPublicSearch: localOnly,
} as const satisfies Record<RateLimiterName, RedisLimiterOutagePolicy>;

export interface RedisDataConsumerPolicy {
  readonly class: RedisOutageClass;
  readonly recovery: string;
  readonly staleBound?: string;
}

export const REDIS_DATA_CONSUMERS = {
  'ovie/oauth-grants': {
    class: 'mandatory',
    recovery: 'Deny code issuance, exchange, refresh, and revocation',
  },
  'auth/rate-limit': {
    class: 'mandatory',
    recovery:
      'When store is Upstash/local Redis and the backend is down: fail closed for OTP/passwordless/credential paths (deny + Retry-After). Intentional non-prod memory store uses a process-local counter (not treated as outage). Fail open only for non-abuse Better Auth paths during durable-backend outage. Sessions stay in Postgres plus the cookie cache',
  },
  'musicfetch/budget-guard': {
    class: 'mandatory',
    recovery: 'Deny in production when Redis is missing',
  },
  'profile-search/budget': {
    class: 'mandatory',
    recovery: 'Deny in production when Redis is missing',
  },
  'teleprompter/upload-intents': {
    class: 'mandatory',
    recovery:
      'Deny intent creation and token issuance until durable aggregate accounting is available',
  },
  'webhooks/recent-dispatch': {
    class: 'mandatory',
    recovery: 'Deny in production when Redis is missing',
  },
  idempotency: {
    class: 'mandatory',
    recovery: 'requireBackend fail-closed; otherwise bounded memory',
  },
  'db/cache': {
    class: 'optional',
    recovery: 'Origin-read on miss',
    staleBound: 'ttlSeconds (default 60s)',
  },
  'onboarding/handle-availability-cache': {
    class: 'optional',
    recovery: 'Origin-read on miss',
    staleBound: '5m available / 30d claimed',
  },
  'auth/ban-check': {
    class: 'optional',
    recovery: 'Origin DB; fail-open only if DB and cache are down',
    staleBound: '2m active / 5m banned',
  },
  'auth/sentry-rate-limit': {
    class: 'optional',
    recovery: 'Drop/sample; fail-open to captureError',
  },
} as const satisfies Record<string, RedisDataConsumerPolicy>;

function limiterRequiresRedis(config: RateLimitConfig): boolean {
  return config.requireRedis === true;
}

export function unpinnedLimiterPolicies(
  limiterNames: readonly string[],
  policies: Readonly<Record<string, RedisLimiterOutagePolicy>>
): string[] {
  return limiterNames
    .filter(name => policies[name] === undefined)
    .sort((a, b) => a.localeCompare(b));
}

export function mandatoryLimitersMissingRequireRedis(
  configs: RateLimiterConfigMap,
  policies: typeof RATE_LIMIT_OUTAGE_POLICY = RATE_LIMIT_OUTAGE_POLICY
): string[] {
  return (Object.keys(policies) as RateLimiterName[])
    .filter(name => policies[name].class === 'mandatory')
    .filter(name => name !== 'musicBrainzLookup')
    .filter(name => !limiterRequiresRedis(configs[name]))
    .sort((a, b) => a.localeCompare(b));
}

export function wrongPolicyLimiters(
  configs: RateLimiterConfigMap,
  policies: typeof RATE_LIMIT_OUTAGE_POLICY = RATE_LIMIT_OUTAGE_POLICY
): string[] {
  return (Object.keys(policies) as RateLimiterName[])
    .filter(name => {
      const policy = policies[name];
      const requiresRedis = limiterRequiresRedis(configs[name]);
      if (policy.class === 'mandatory' && name !== 'musicBrainzLookup') {
        return !requiresRedis;
      }
      if (policy.class === 'local') {
        return requiresRedis;
      }
      return false;
    })
    .sort((a, b) => a.localeCompare(b));
}

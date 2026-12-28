/**
 * Unified Rate Limiting Module
 *
 * A centralized rate limiting system for the Jovie application.
 *
 * Features:
 * - Redis-backed rate limiting with Upstash (production)
 * - In-memory fallback for development/when Redis unavailable
 * - Consistent interface across all rate limiters
 * - Pre-configured limiters for common use cases
 * - Utility functions for IP extraction and header generation
 *
 * Usage:
 * ```typescript
 * import { avatarUploadLimiter, getClientIP, createRateLimitHeaders } from '@/lib/rate-limit';
 *
 * export async function POST(request: Request) {
 *   const ip = getClientIP(request);
 *   const result = await avatarUploadLimiter.limit(userId);
 *
 *   if (!result.success) {
 *     return NextResponse.json(
 *       { error: 'Rate limit exceeded' },
 *       { status: 429, headers: createRateLimitHeaders(result) }
 *     );
 *   }
 *
 *   // Process request...
 * }
 * ```
 */

export type { RateLimiterName } from './config';

// Configuration
export { parseWindowToMs, RATE_LIMITERS } from './config';
// Pre-configured Limiter Instances
export {
  accountDeleteLimiter,
  accountEmailLimiter,
  accountExportLimiter,
  acquisitionCaptureGlobalLimiter,
  acquisitionCaptureIpLimiter,
  adminCreatorIngestLimiter,
  adminFitScoresLimiter,
  adminImpersonateLimiter,
  agentCreatorLookupLimiter,
  agentProfileCreateLimiter,
  agentWriteGlobalLimiter,
  aiChatLimiter,
  aiChatWeeklyFreeLimiter,
  aiChatWeeklyMaxLimiter,
  aiChatWeeklyPlanAwareLimiter,
  aiChatWeeklyProLimiter,
  albumArtGenerationBurstLimiter,
  albumArtGenerationLimiter,
  anonymousOnboardingChatAsnLimiter,
  anonymousOnboardingChatFirstTouchLimiter,
  anonymousOnboardingChatIpLimiter,
  anonymousOnboardingChatSessionLimiter,
  apiLimiter,
  appleMusicRescanFreeLimiter,
  appleMusicRescanPaidLimiter,
  appleMusicRescanPlanAwareLimiter,
  appleMusicSearchLimiter,
  artworkUploadLimiter,
  avatarUploadLimiter,
  bioImportFromUrlHourlyLimiter,
  bioImportFromUrlLimiter,
  changelogSubscribeLimiter,
  checkAccountDeleteRateLimit,
  checkAccountEmailRateLimit,
  checkAccountExportRateLimit,
  checkAdminCreatorIngestRateLimit,
  checkAdminFitScoresRateLimit,
  checkAdminOutreachRateLimit,
  checkAiChatRateLimit,
  checkAiChatRateLimitForPlan,
  checkAnonymousChatRateLimit,
  checkAppleMusicRescanRateLimit,
  checkAuthenticatedOnboardingChatRateLimit,
  checkDspDiscoveryRateLimit,
  checkIsrcRescanRateLimit,
  checkOnboardingRateLimit,
  checkReleaseRefreshRateLimit,
  checkSpotifyClaimRateLimit,
  checkSpotifyPublicSearchRateLimit,
  checkSpotifyRefreshRateLimit,
  checkSpotifySearchRateLimit,
  checkTrackingRateLimit,
  checkVerificationRequestRateLimit,
  checkWrapLinkRateLimit,
  claimTokenAccessLimiter,
  dashboardLinksLimiter,
  deployPromoteLimiter,
  dspDiscoveryLimiter,
  generalLimiter,
  getAllLimiters,
  handleCheckLimiter,
  headerSearchLimiter,
  healthLimiter,
  inspectPressSourceHourlyLimiter,
  inspectPressSourceLimiter,
  investorPortalTokenLimiter,
  isrcRescanLimiter,
  libraryAssetShareAccessLimiter,
  merchCheckoutLimiter,
  musicBrainzLookupLimiter,
  navigationTelemetryLimiter,
  onboardingLimiter,
  paymentIntentLimiter,
  publicArtistApiLimiter,
  publicClickLimiter,
  publicProfileCaptureDismissalLimiter,
  publicProfileLimiter,
  publicProfilePacEventLimiter,
  publicVisitLimiter,
  releaseRefreshFreeLimiter,
  releaseRefreshPaidLimiter,
  releaseRefreshPlanAwareLimiter,
  riderPublicAccessLimiter,
  riderUnlockLimiter,
  smartLinkCreateGlobalLimiter,
  smartLinkCreateLimiter,
  spotifyClaimLimiter,
  spotifyPublicSearchLimiter,
  spotifyRefreshLimiter,
  spotifySearchApiLimiter,
  spotifySearchLimiter,
  tipCheckoutLimiter,
  trackingClicksLimiter,
  trackingIpClicksLimiter,
  trackingIpVisitsLimiter,
  trackingVisitsLimiter,
  verificationRequestLimiter,
  waitlistJoinLimiter,
  wrapLinkAnonymousLimiter,
  wrapLinkLimiter,
  youtubeThumbnailPreviewBurstLimiter,
  youtubeThumbnailPreviewChannelLimiter,
  youtubeThumbnailPreviewCooldownLimiter,
  youtubeThumbnailPreviewVisitorLimiter,
} from './limiters';
export {
  clearStore,
  forceCleanup,
  getStoreSize,
  MemoryRateLimiter,
} from './memory-limiter';
export type {
  RedisCallerUnavailableAction,
  RedisDataConsumerPolicy,
  RedisLimiterOutagePolicy,
  RedisOutageClass,
} from './outage-policy';
export {
  mandatoryLimitersMissingRequireRedis,
  RATE_LIMIT_OUTAGE_POLICY,
  REDIS_DATA_CONSUMERS,
  unpinnedLimiterPolicies,
  wrongPolicyLimiters,
} from './outage-policy';
// Plan-Aware Rate Limiter Factory
export { createPlanAwareRateLimiter } from './plan-aware-limiter';
export {
  appleMusicLookupLimiter,
  deezerLookupLimiter,
} from './provider-egress-limiters';
export type { RateLimiterBackend, RateLimiterOptions } from './rate-limiter';
// Rate Limiter Classes
export {
  createRateLimiter,
  isRateLimitingEnabled,
  RateLimiter,
} from './rate-limiter';
export {
  createRedisRateLimiter,
  getRedisClient,
  isRedisAvailable,
} from './redis-limiter';
// Types
export type {
  PlanAwareLimiterOptions,
  PlanAwareRateLimiter,
  PlanRateLimitConfig,
  PublicEndpointType,
  RateLimitConfig,
  RateLimitKeyType,
  RateLimitReadResult,
  RateLimitResult,
  RateLimitStatus,
  TrackingEndpointType,
} from './types';
// Per-account cost limiters (JOV-17313)
export {
  ALBUM_ART_GLOBAL_KEY,
  adminCostRateLimit,
  adminCostRoutesLimiter,
  aiChatRetouchBurstLimiter,
  aiChatRetouchLimiter,
  aiChatVoicePromoBurstLimiter,
  aiChatVoicePromoLimiter,
  albumArtGenerationGlobalLimiter,
  limitChatToolUse,
  limitUserOr429,
  teleprompterUploadIpLimiter,
  teleprompterUploadUserLimiter,
  userAiGenerationLimiter,
  userPaidEnrichmentLimiter,
  userUploadsLimiter,
} from './user-cost-limiters';
export type { StandardRateLimitHeaderOptions } from './utils';
// Utilities
export {
  allowIfRateLimitBackendDegraded,
  createRateLimitHeaders,
  createRateLimitHeadersFromStatus,
  createRateLimitKey,
  formatTimeRemaining,
  getClientIP,
  rateLimitDenialMessage,
  rateLimitDenialStatus,
  withDeniedRateLimitReason,
} from './utils';

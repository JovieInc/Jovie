/**
 * Feature catalog — the entitlement decision tree, answered once per feature.
 *
 * Every registry key must have exactly one entry here (enforced by
 * `features.test.ts`), so a new entitlement cannot ship without someone
 * answering canon/ENTITLEMENTS.md § Decision tree: who sees the gate, whether
 * it is a feature or a limit, where it is exposed, where it is enforced and
 * how usage is metered. Plan values (free limit, paid limits) are NOT copied
 * here: they stay in `registry.ts` and are read through `decideEntitlement`.
 *
 * `status` records today's truth from the Dec 17 2026 inventory
 * (docs/entitlements/inventory.md). The paydown job moves every entry to
 * `enforced`; the entitlement gate guard ratchet blocks new bypasses.
 *
 * Client-safe: data only.
 */

import type { EntitlementKey, EntitlementSurface } from './verdict';

export type FeatureGateStatus =
  /** Server-enforced through the registry on every surface that exposes it. */
  | 'enforced'
  /** Enforced on some surfaces; others skip the check or decide locally. */
  | 'partial'
  /** Only the UI hides it; the server route accepts the call. */
  | 'ui-only'
  /** The registry says paid, but no surface checks it. */
  | 'ungated'
  /** Key exists, feature does not (yet); a pricing claim with nothing behind it. */
  | 'no-feature';

export interface FeatureDecision {
  /** Registry key, or null for a gate that bypasses the registry today. */
  readonly key: EntitlementKey | null;
  readonly id: string;
  /** Creator-facing gates may upsell; fan-facing gates are always hidden. */
  readonly audience: 'creator' | 'fan-facing';
  readonly kind: 'feature' | 'limit';
  /** Surfaces where a user can reach the feature. */
  readonly exposedOn: readonly EntitlementSurface[];
  /** Surfaces that enforce it server-side today. */
  readonly enforcedOn: readonly EntitlementSurface[];
  /** Where usage is counted, for limits and for Summer's activation moves. */
  readonly meter: string | null;
  readonly status: FeatureGateStatus;
  /** What is wrong today, for the paydown job. */
  readonly debt?: string;
}

export const FEATURE_CATALOG: readonly FeatureDecision[] = [
  // --- Limits ---------------------------------------------------------------
  {
    key: 'aiWeeklyMessageLimit',
    id: 'ai-chat-messages',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['chat', 'mobile-chat', 'web'],
    enforcedOn: ['chat', 'mobile-chat'],
    meter:
      'Upstash ai:chat:weekly:{plan} sliding window (lib/rate-limit/config.ts)',
    status: 'partial',
    debt: 'Denial is 429 RATE_LIMITED with no upgrade data; mobile returns plain text; limiters.ts:847 repeats "70" as a literal.',
  },
  {
    key: 'aiRetouchDailyLimit',
    id: 'ai-retouching-daily',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['chat'],
    enforcedOn: ['chat'],
    meter: 'retouch jobs since UTC midnight (lib/services/retouching/jobs.ts)',
    status: 'partial',
    debt: 'Budget is decided by decideEntitlement and fails closed; the chat result still uses its own DAILY_LIMIT_REACHED code instead of the presented QUOTA_EXHAUSTED stub.',
  },
  {
    key: 'aiPitchGenPerRelease',
    id: 'ai-pitch-per-release',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['chat'],
    enforcedOn: [],
    meter: null,
    status: 'ungated',
    debt: 'Dec 17 2026 call: keep 1 / 5 / unlimited (each pitch costs inference). release-pitch.ts must count per release; JOV-17481.',
  },
  {
    key: 'contactsLimit',
    id: 'saved-contacts',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['web', 'api'],
    enforcedOn: ['web'],
    meter: 'count(creatorContactPeople) in the save transaction',
    status: 'partial',
    debt: 'Web save is decided by decideEntitlement and fails closed at Free limits; actions invoke is not wired.',
  },
  {
    key: 'chatFileUploadLimit',
    id: 'chat-file-uploads',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['chat'],
    enforcedOn: [],
    meter: 'client batch count only',
    status: 'ui-only',
    debt: 'Dec 17 2026 call: keep 5 per batch on Free (cost and abuse cap). api/chat/files upload-token and confirm must enforce it; JOV-17481.',
  },
  {
    key: 'profileMonitoringLimit',
    id: 'profile-monitoring',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['web'],
    enforcedOn: ['web'],
    meter: 'monitored surfaces seeded per workspace (profiles/data.ts)',
    status: 'enforced',
  },
  {
    key: 'analyticsRetentionDays',
    id: 'analytics-history',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['web', 'chat'],
    enforcedOn: ['web'],
    meter: null,
    status: 'partial',
    debt: 'Retention is clamped by clampRangeToRetention, not a decideEntitlement verdict; a billing outage uses Free retention.',
  },
  {
    key: 'smartLinksLimit',
    id: 'smart-links-count',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['web', 'cli'],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
    debt: 'Null on every plan. Real limits live outside the registry: FREE_LINKS_PER_MONTH=3 (smart-link-mvp/contract.ts) and SMART_LINK_SOFT_CAP=100 copied in 3 files.',
  },
  // --- Features --------------------------------------------------------------
  {
    key: 'canExportContacts',
    id: 'contact-export',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'api'],
    enforcedOn: ['api'],
    meter: null,
    status: 'enforced',
  },
  {
    key: 'canAccessAdvancedAnalytics',
    id: 'advanced-analytics',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'chat'],
    enforcedOn: [],
    meter: null,
    status: 'ungated',
    debt: 'Dec 17 2026 call: keep Pro. Longer history is already enforced by analyticsRetentionDays; the geographic breakdown must check this key; JOV-17481.',
  },
  {
    key: 'canFilterSelfFromAnalytics',
    id: 'self-traffic-filter',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web'],
    enforcedOn: ['web'],
    meter: null,
    // Dec 17 2026 call: Free on every plan, so stats never count an artist's
    // own visits as fans. Settings reads this key instead of isPro.
    status: 'enforced',
  },
  {
    key: 'canAccessAdPixels',
    id: 'ad-pixels',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'api', 'public-profile'],
    enforcedOn: ['api', 'public-profile'],
    meter: null,
    status: 'partial',
    debt: 'Settings UI gates on isPro instead of the verdict.',
  },
  {
    key: 'canAutoCreateLinks',
    id: 'automatic-links',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web'],
    enforcedOn: ['web'],
    meter: null,
    status: 'enforced',
  },
  {
    key: 'canBeVerified',
    id: 'verified-badge',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'api'],
    enforcedOn: ['api'],
    meter: null,
    status: 'enforced',
  },
  {
    key: 'aiCanUseTools',
    id: 'ai-tool-use',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['chat', 'mobile-chat', 'api'],
    enforcedOn: ['chat'],
    meter: null,
    status: 'partial',
    debt: 'True on Free in the registry, but chat forces it false unless verified Pro; mobile skips the downgrade.',
  },
  {
    key: 'canGenerateAlbumArt',
    id: 'album-art',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['chat', 'web', 'api'],
    enforcedOn: ['chat', 'api'],
    meter: null,
    status: 'enforced',
  },
  {
    key: 'canCreateManualReleases',
    id: 'manual-releases',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'api'],
    enforcedOn: [],
    meter: null,
    status: 'enforced',
    debt: 'True on every plan; gate cannot deny.',
  },
  {
    key: 'canAccessTasksWorkspace',
    id: 'tasks-workspace',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'chat', 'mobile-chat', 'api'],
    enforcedOn: ['web', 'chat'],
    meter: null,
    status: 'partial',
    debt: 'TASKS_WORKSPACE_LOCKED code outside the shared vocabulary; mobile chat has no locked stub; actions invoke not wired.',
  },
  {
    key: 'canGenerateReleasePlans',
    id: 'release-plans',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'chat'],
    enforcedOn: ['web'],
    meter: null,
    status: 'partial',
    debt: 'RELEASE_PLAN_LOCKED code outside the shared vocabulary; chat path not yet presented through presentDenial.',
  },
  {
    key: 'canAccessMetadataSubmissionAgent',
    id: 'metadata-submission-agent',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'api'],
    enforcedOn: ['api'],
    meter: null,
    status: 'enforced',
  },
  {
    key: 'canAccessFutureReleases',
    id: 'pre-release-pages',
    audience: 'fan-facing',
    kind: 'feature',
    exposedOn: ['web', 'public-profile'],
    enforcedOn: ['public-profile'],
    meter: null,
    status: 'partial',
    debt: 'Settings path is not yet routed through decideEntitlement.',
  },
  {
    key: 'canSendNotifications',
    id: 'release-emails',
    audience: 'fan-facing',
    kind: 'feature',
    exposedOn: ['web', 'email'],
    enforcedOn: ['email'],
    meter: 'per-creator email quota + reserveIncludedReleaseEmail',
    status: 'partial',
    debt: 'Send tiers (QUOTA_LIMITS) live in notifications/quota.ts outside the registry; release-email-cap.ts still compares raw plan strings.',
  },
  {
    key: 'canEditSmartLinks',
    id: 'smart-link-editing',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web'],
    enforcedOn: [],
    meter: null,
    status: 'enforced',
    debt: 'True on every plan; gate cannot deny.',
  },
  {
    key: 'canAccessInbox',
    id: 'inbox',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessPreSave',
    id: 'pre-save',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'public-profile'],
    enforcedOn: [],
    meter: null,
    status: 'ungated',
    debt: 'Dec 17 2026 call: keep Pro (release-time upgrade moment). api/pre-save/* accepts Free and must check this key; JOV-17481.',
  },
  {
    key: 'canAccessTipping',
    id: 'tipping',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'public-profile'],
    enforcedOn: ['web', 'public-profile'],
    meter: null,
    // Dec 17 2026 call: Free on every plan. Jovie earns a platform fee on each
    // tip, so a paywall here blocks revenue. Routes accept every plan, matching.
    status: 'enforced',
  },
  {
    key: 'canAccessUrlEncryption',
    id: 'url-encryption',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
    debt: 'Advertised on Pro; no code reads the key.',
  },
  {
    key: 'canAccessStripeConnect',
    id: 'stripe-connect-payouts',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'api'],
    enforcedOn: ['web', 'api'],
    meter: null,
    // Dec 17 2026 call: Free on every plan. Tips cannot pay out without
    // Connect, so it follows tipping. api/stripe-connect/* accept every plan.
    status: 'enforced',
  },
  {
    key: 'canAccessFanSubscriptions',
    id: 'fan-subscriptions',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessEmailCampaigns',
    id: 'email-campaigns',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessApiKeys',
    id: 'api-keys',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessTeamManagement',
    id: 'team-management',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessWebhooks',
    id: 'webhooks',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessWhiteLabel',
    id: 'white-label',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessAbTesting',
    id: 'ab-testing',
    audience: 'creator',
    kind: 'feature',
    exposedOn: [],
    enforcedOn: [],
    meter: null,
    status: 'no-feature',
  },
  {
    key: 'canAccessMerchCreation',
    id: 'merch-creation',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['chat', 'mobile-chat', 'api'],
    enforcedOn: ['chat', 'api'],
    meter: null,
    status: 'partial',
    debt: 'Paid-only (Tim, Dec 17). Mobile chat drops the tools instead of a locked stub, so no upgrade prompt.',
  },
  {
    key: 'canAccessAiRetouching',
    id: 'ai-retouching',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['chat'],
    enforcedOn: ['chat'],
    meter: null,
    status: 'enforced',
  },
  // --- Gates with no registry key (bypasses to pay down) ----------------------
  {
    key: null,
    id: 'ai-insights',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web', 'api', 'chat'],
    enforcedOn: ['api'],
    meter: null,
    status: 'partial',
    debt: 'Raw isPro in api/insights/*; two routes return 200 with an empty list (silent denial).',
  },
  {
    key: null,
    id: 'promo-downloads',
    audience: 'fan-facing',
    kind: 'feature',
    exposedOn: ['web', 'api', 'public-profile'],
    enforcedOn: ['api', 'public-profile'],
    meter: null,
    status: 'partial',
    debt: 'Raw isPro / plan === free checks in 5 routes and the download page.',
  },
  {
    key: null,
    id: 'double-opt-in-off',
    audience: 'creator',
    kind: 'feature',
    exposedOn: ['web'],
    enforcedOn: ['web'],
    meter: null,
    status: 'partial',
    debt: 'hasAdvancedFeatures in lib/domain/profile.ts with no registry key.',
  },
  {
    key: null,
    id: 'free-cli-smart-links-monthly',
    audience: 'creator',
    kind: 'limit',
    exposedOn: ['cli', 'mcp', 'api'],
    enforcedOn: ['api'],
    meter: 'smart-link-mvp store monthly count per connection',
    status: 'partial',
    debt: 'FREE_LINKS_PER_MONTH=3 lives outside the registry; CLI drops the plansUrl the server sends.',
  },
];

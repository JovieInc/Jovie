import type { RateLimitConfig } from './types';

/** Per-account (user id) cost budgets for uploads, AI and paid APIs (JOV-17313). */
const perUser = {
  analytics: false,
  algorithm: 'sliding-window',
  trafficClass: 'authenticated',
} as const;

/** Spend limits mirror album art: durable Redis, deny on outage. */
const perUserSpend = { ...perUser, requireRedis: true } as const;

export const USER_COST_RATE_LIMITERS = {
  /** Shared by every user upload-token/confirm/convert route: 60/hour. */
  userUploads: {
    ...perUser,
    name: 'User Uploads',
    limit: 60,
    window: '1 h',
    prefix: 'user_uploads',
  } satisfies RateLimitConfig,

  /** Non-chat AI routes (conversation titles, insights, canvas): 30/hour. */
  userAiGeneration: {
    ...perUser,
    name: 'User AI Generation',
    limit: 30,
    window: '1 h',
    prefix: 'user_ai_generation',
  } satisfies RateLimitConfig,

  /** Paid MusicFetch onboarding enrichment: 10/hour. */
  userPaidEnrichment: {
    ...perUserSpend,
    name: 'User Paid Enrichment',
    limit: 10,
    window: '1 h',
    prefix: 'user_paid_enrichment',
  } satisfies RateLimitConfig,

  /** Operator-only routes that call paid APIs or AI (leads, media, ingest): 60/hour. */
  adminCostRoutes: {
    ...perUser,
    name: 'Admin Cost Routes',
    limit: 60,
    window: '1 h',
    prefix: 'admin_cost_routes',
  } satisfies RateLimitConfig,

  /** Chat voice promo (ElevenLabs): 6/day. */
  aiChatVoicePromo: {
    ...perUserSpend,
    name: 'AI Chat Voice Promo',
    limit: 6,
    window: '1 d',
    prefix: 'ai_chat_voice_promo',
  } satisfies RateLimitConfig,

  /** Chat voice promo burst: 2/minute. */
  aiChatVoicePromoBurst: {
    ...perUserSpend,
    name: 'AI Chat Voice Promo Burst',
    limit: 2,
    window: '1 m',
    prefix: 'ai_chat_voice_promo_burst',
  } satisfies RateLimitConfig,

  /** Chat photo retouch (Gemini): 10/day. */
  aiChatRetouch: {
    ...perUserSpend,
    name: 'AI Chat Retouch',
    limit: 10,
    window: '1 d',
    prefix: 'ai_chat_retouch',
  } satisfies RateLimitConfig,

  /** Chat photo retouch burst: 2/minute. */
  aiChatRetouchBurst: {
    ...perUserSpend,
    name: 'AI Chat Retouch Burst',
    limit: 2,
    window: '1 m',
    prefix: 'ai_chat_retouch_burst',
  } satisfies RateLimitConfig,

  /**
   * Ship now: admit 30 daily teleprompter upload intents per account and 100
   * per client IP. Re-evaluate when: legitimate admission denials are observed
   * in telemetry. Then: adjust both ceilings together without enabling Redis
   * fallback.
   */
  teleprompterUploadUser: {
    name: 'Teleprompter Upload (User)',
    limit: 30,
    window: '1 d',
    prefix: 'teleprompter_upload_user',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'authenticated',
    requireRedis: true,
  } satisfies RateLimitConfig,

  /** Cross-account ceiling paired with teleprompterUploadUser above. */
  teleprompterUploadIp: {
    name: 'Teleprompter Upload (IP)',
    limit: 100,
    window: '1 d',
    prefix: 'teleprompter_upload_ip',
    analytics: false,
    algorithm: 'fixed-window',
    trafficClass: 'anonymous',
    requireRedis: true,
  } satisfies RateLimitConfig,

  /**
   * Kit shot attempts per creator (JOV-17676): 60/day, 20 shots at 3
   * attempts, about $0.90 at the pinned price. Every attempt counts, pass or
   * fail, so the Gateway spend has a hard stop.
   */
  kitShotAttempts: {
    ...perUserSpend,
    name: 'Kit Shot Attempts',
    limit: 60,
    window: '1 d',
    prefix: 'kit_shot_attempts',
  } satisfies RateLimitConfig,

  /**
   * Kit shot attempts across all creators: 140/day, about $2.10 at the pinned
   * price, under the $5/day Gateway spend alert. Keyed on one global id.
   */
  kitShotAttemptsGlobal: {
    ...perUserSpend,
    name: 'Kit Shot Attempts (global)',
    limit: 140,
    window: '1 d',
    prefix: 'kit_shot_attempts_global',
  } satisfies RateLimitConfig,

  /**
   * Cover requests across all artists: 66/day. Each draws three images at
   * about one cent, so covers cost about $2 a day at most. Keyed on one
   * global id, on top of each artist's own daily limit.
   */
  albumArtGenerationGlobal: {
    ...perUserSpend,
    name: 'Album Art Generation (global)',
    limit: 66,
    window: '1 d',
    prefix: 'album_art_generation_global',
  } satisfies RateLimitConfig,
};

/**
 * Auth/reserve-step free-text that mirrors optional Instagram / TikTok /
 * Share Audience Size enrichment chips (ONB-78 / JOV-16328, ONB-80 / JOV-16336).
 *
 * Without a client intercept, “add instagram” invents Attach Account cards and
 * “share audience size” invents a Spotify-follower Q&A — dishonest signup
 * progress. This parser only admits whole-message chip / band mirrors so
 * unrelated chat stays put.
 */

import type { AudienceBand } from '@/lib/chat/tools/onboarding-signals';
import {
  isAllowedEnrichmentSocialUrl,
  type PostKeepSocialPlatform,
} from '@/lib/onboarding/post-keep-enrichment-notes';

export type EnrichmentStepCtaIntent =
  | { readonly kind: 'open-social' }
  | { readonly kind: 'platform'; readonly platform: PostKeepSocialPlatform }
  | {
      readonly kind: 'social-url';
      readonly platform: PostKeepSocialPlatform;
      readonly url: string;
    }
  | { readonly kind: 'open-audience' }
  | { readonly kind: 'audience-band'; readonly band: AudienceBand };

/** Opens the panel without picking a platform (chip label / both networks). */
const OPEN_SOCIAL_PATTERN =
  /^(?:(?:please\s+)?(?:add|note|share|link)\s+)?(?:instagram\s*(?:\/|&|and|,)\s*tiktok|tiktok\s*(?:\/|&|and|,)\s*instagram|social(?:s|\s+media)?(?:\s+(?:links?|profiles?|accounts?))?)(?:\s+please)?$/i;

const INSTAGRAM_PATTERN =
  /^(?:(?:please\s+)?(?:add|note|share|link)\s+)?(?:my\s+)?instagram(?:\s+(?:link|url|profile|account|handle))?(?:\s+please)?$/i;

const TIKTOK_PATTERN =
  /^(?:(?:please\s+)?(?:add|note|share|link)\s+)?(?:my\s+)?tiktok(?:\s+(?:link|url|profile|account|handle))?(?:\s+please)?$/i;

/** Opens audience panel (chip label / share audience). */
const OPEN_AUDIENCE_PATTERN =
  /^(?:(?:please\s+)?(?:add|note|share|tell|give)\s+)?(?:(?:my|the)\s+)?(?:audience(?:\s+size)?|follower(?:s)?\s+count|how\s+big\s+(?:is\s+)?(?:my\s+)?audience)(?:\s+please)?$/i;

/** Exact chip captions / enum-ish band phrases → note band. */
const AUDIENCE_BAND_PHRASES: ReadonlyArray<{
  readonly band: AudienceBand;
  readonly pattern: RegExp;
}> = [
  {
    band: 'under_500',
    pattern:
      /^(?:under|below|less\s+than|<)\s*500(?:\s*(?:followers|people))?$/i,
  },
  {
    band: '500_to_5k',
    pattern:
      /^(?:500\s*(?:to|-|–)\s*5k|500\s*[-–]\s*5,?000|500\s+to\s+5,?000)(?:\s*(?:followers|people))?$/i,
  },
  {
    band: '5k_to_50k',
    pattern:
      /^(?:5k\s*(?:to|-|–)\s*50k|5,?000\s*(?:to|-|–)\s*50,?000)(?:\s*(?:followers|people))?$/i,
  },
  {
    band: '50k_to_500k',
    pattern:
      /^(?:50k\s*(?:to|-|–)\s*500k|50,?000\s*(?:to|-|–)\s*500,?000)(?:\s*(?:followers|people))?$/i,
  },
  {
    band: 'over_500k',
    pattern:
      /^(?:500k\+|over\s*500k|more\s+than\s*500k|500,?000\+)(?:\s*(?:followers|people))?$/i,
  },
];

/**
 * Whole-message size answers only (“about 2k”, “12,000 followers”) — not
 * sentences that merely mention a number. Mirrors engine parseAudienceBand
 * thresholds without importing the engine module.
 */
const SIZE_ONLY_PATTERN =
  /^(?:(?:about|around|roughly|approx(?:imately)?)\s+)?\d[\d,.]*\s*(?:k|m|thousand|million)?(?:\s+(?:followers|people|monthly|listeners?))?$/i;

function audienceBandFromSizeOnly(text: string): AudienceBand | null {
  const match = /(\d[\d,.]*)\s*(k|m|thousand|million)?/i.exec(text);
  if (!match?.[1]) return null;
  const base = Number.parseFloat(match[1].replaceAll(',', ''));
  if (!Number.isFinite(base)) return null;
  const unit = match[2]?.toLowerCase();
  const multiplier =
    unit === 'k' || unit === 'thousand'
      ? 1_000
      : unit === 'm' || unit === 'million'
        ? 1_000_000
        : 1;
  const count = base * multiplier;
  if (count < 500) return 'under_500';
  if (count < 5_000) return '500_to_5k';
  if (count < 50_000) return '5k_to_50k';
  if (count < 500_000) return '50k_to_500k';
  return 'over_500k';
}

function platformFromAllowedUrl(raw: string): PostKeepSocialPlatform | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isAllowedEnrichmentSocialUrl(trimmed, 'instagram')) return 'instagram';
  if (isAllowedEnrichmentSocialUrl(trimmed, 'tiktok')) return 'tiktok';
  return null;
}

function audienceBandFromPhrase(core: string): AudienceBand | null {
  for (const entry of AUDIENCE_BAND_PHRASES) {
    if (entry.pattern.test(core)) return entry.band;
  }
  if (SIZE_ONLY_PATTERN.test(core)) {
    return audienceBandFromSizeOnly(core);
  }
  return null;
}

export function parseEnrichmentStepCtaIntent(
  text: string
): EnrichmentStepCtaIntent | null {
  const trimmed = text.replaceAll(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  const urlPlatform = platformFromAllowedUrl(trimmed);
  if (urlPlatform) {
    return { kind: 'social-url', platform: urlPlatform, url: trimmed };
  }

  const core = trimmed.replace(/[.!]+$/g, '').trim();
  if (!core) return null;

  if (OPEN_SOCIAL_PATTERN.test(core)) {
    return { kind: 'open-social' };
  }

  if (INSTAGRAM_PATTERN.test(core)) {
    return { kind: 'platform', platform: 'instagram' };
  }

  if (TIKTOK_PATTERN.test(core)) {
    return { kind: 'platform', platform: 'tiktok' };
  }

  if (OPEN_AUDIENCE_PATTERN.test(core)) {
    return { kind: 'open-audience' };
  }

  const band = audienceBandFromPhrase(core);
  if (band) {
    return { kind: 'audience-band', band };
  }

  return null;
}

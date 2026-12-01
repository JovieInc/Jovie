/**
 * Auth/reserve-step free-text that mirrors optional Instagram / TikTok
 * enrichment chips (ONB-78 / JOV-16328).
 *
 * Without a client intercept, “add instagram” / “add tiktok” hit the LLM and
 * invent “Link ready to attach” cards — dishonest signup progress. This parser
 * only admits whole-message chip mirrors so unrelated chat stays put.
 */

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
    };

/** Opens the panel without picking a platform (chip label / both networks). */
const OPEN_SOCIAL_PATTERN =
  /^(?:(?:please\s+)?(?:add|note|share|link)\s+)?(?:instagram\s*(?:\/|&|and|,)\s*tiktok|tiktok\s*(?:\/|&|and|,)\s*instagram|social(?:s|\s+media)?(?:\s+(?:links?|profiles?|accounts?))?)(?:\s+please)?$/i;

const INSTAGRAM_PATTERN =
  /^(?:(?:please\s+)?(?:add|note|share|link)\s+)?(?:my\s+)?instagram(?:\s+(?:link|url|profile|account|handle))?(?:\s+please)?$/i;

const TIKTOK_PATTERN =
  /^(?:(?:please\s+)?(?:add|note|share|link)\s+)?(?:my\s+)?tiktok(?:\s+(?:link|url|profile|account|handle))?(?:\s+please)?$/i;

function platformFromAllowedUrl(raw: string): PostKeepSocialPlatform | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isAllowedEnrichmentSocialUrl(trimmed, 'instagram')) return 'instagram';
  if (isAllowedEnrichmentSocialUrl(trimmed, 'tiktok')) return 'tiktok';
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

  return null;
}

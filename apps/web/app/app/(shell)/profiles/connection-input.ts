import {
  looksLikeUrlOrDomain,
  rankPlatformOptions,
} from '@/components/features/dashboard/molecules/universal-link-input/utils';
import { PLATFORM_OPTIONS } from '@/components/features/dashboard/molecules/universalLinkInput.constants';
import { canonicalizeSurfaceUrl } from '@/lib/profile-surfaces/contracts';
import { detectPlatform } from '@/lib/utils/platform-detection';
import { isSubsUrl } from '@/lib/utils/platform-detection/subs';

const HANDLE_PLATFORM_IDS = new Set([
  'instagram',
  'tiktok',
  'youtube',
  'twitter',
  'facebook',
  'soundcloud',
  'twitch',
  'linkedin',
  'venmo',
  'threads',
  'telegram',
  'snapchat',
]);

const HANDLE_OPTIONS = PLATFORM_OPTIONS.filter(option =>
  HANDLE_PLATFORM_IDS.has(option.id)
);

export interface ConnectionIntakeCandidate {
  readonly id: string;
  readonly platformId: string;
  readonly platformName: string;
  readonly icon: string;
  readonly category: 'dsp' | 'social' | 'website';
  readonly url: string;
  readonly handle: string | null;
  readonly title: string;
}

interface ConnectionIntakeResult {
  readonly candidate: ConnectionIntakeCandidate | null;
  readonly suggestions: readonly ConnectionIntakeCandidate[];
  readonly error: string | null;
}

function comparablePlatformId(value: string): string {
  return value.replaceAll('-', '_').replace(/^x$/, 'twitter');
}

function isExistingPlatform(
  platformId: string,
  existingPlatforms: readonly string[]
): boolean {
  const comparable = comparablePlatformId(platformId);
  return existingPlatforms.some(
    existing => comparablePlatformId(existing) === comparable
  );
}

function extractHandle(url: string): string | null {
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname
      .split('/')
      .filter(Boolean)
      .at(-1)
      ?.replace(/^@/, '');
    return segment ? `@${segment}` : null;
  } catch {
    return null;
  }
}

function toCandidate(
  input: string,
  creatorName?: string
): ConnectionIntakeCandidate | null {
  const entered = detectPlatform(input, creatorName);
  const canonical = canonicalizeSurfaceUrl(entered.normalizedUrl);
  if (!canonical) return null;

  // Validate Subs against the entered URL before generic cleanup drops segments.
  const subsUrl = isSubsUrl(input) || isSubsUrl(canonical.url);
  if (subsUrl && !entered.isValid) return null;
  const detected = subsUrl
    ? entered
    : detectPlatform(canonical.url, creatorName);
  const url = canonical.url;
  const knownPlatform = detected.platform.id !== 'website';
  const category =
    detected.platform.category === 'dsp'
      ? 'dsp'
      : knownPlatform
        ? 'social'
        : 'website';

  return {
    id: `${detected.platform.id}:${url}`,
    platformId: detected.platform.id,
    platformName: knownPlatform ? detected.platform.name : 'Website',
    icon: knownPlatform ? detected.platform.icon : 'globe',
    category,
    url,
    handle: extractHandle(url),
    title: knownPlatform ? detected.suggestedTitle : canonical.hostname,
  };
}

function parseHandleIntent(
  input: string
): { readonly handle: string; readonly platformQuery: string } | null {
  const trimmed = input.trim();
  if (!trimmed || looksLikeUrlOrDomain(trimmed)) return null;

  const parts = trimmed.split(/\s+/);
  const rawHandle = parts.at(-1) ?? '';
  const handle = rawHandle.replace(/^@/, '');
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(handle)) return null;

  return {
    handle,
    platformQuery: parts.slice(0, -1).join(' '),
  };
}

function handleSuggestions(
  input: string,
  existingPlatforms: readonly string[],
  creatorName?: string
): readonly ConnectionIntakeCandidate[] {
  const intent = parseHandleIntent(input);
  if (!intent) return [];

  const ranked = rankPlatformOptions(
    intent.platformQuery,
    HANDLE_OPTIONS,
    existingPlatforms
  );

  return ranked
    .filter(option => !isExistingPlatform(option.id, existingPlatforms))
    .slice(0, 5)
    .flatMap(option => {
      const candidate = toCandidate(
        `${option.prefill}${intent.handle}`,
        creatorName
      );
      if (!candidate) return [];
      return [
        {
          ...candidate,
          id: `${option.id}:${candidate.url}`,
          platformId: option.id,
          platformName: option.name,
          icon: option.icon,
          category: option.category === 'music' ? 'dsp' : 'social',
          handle: `@${intent.handle}`,
          title: creatorName
            ? `${creatorName} on ${option.name}`
            : `@${intent.handle} on ${option.name}`,
        },
      ];
    });
}

export function classifyConnectionInput(
  input: string,
  existingPlatforms: readonly string[],
  creatorName?: string
): ConnectionIntakeResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { candidate: null, suggestions: [], error: null };
  }

  if (looksLikeUrlOrDomain(trimmed)) {
    const candidate = toCandidate(trimmed, creatorName);
    return {
      candidate,
      suggestions: [],
      error: candidate
        ? null
        : 'Enter a public URL or domain without credentials.',
    };
  }

  const suggestions = handleSuggestions(
    trimmed,
    existingPlatforms,
    creatorName
  );
  return {
    candidate: null,
    suggestions,
    error:
      suggestions.length > 0
        ? null
        : 'Enter a URL, domain, @handle, or username.',
  };
}

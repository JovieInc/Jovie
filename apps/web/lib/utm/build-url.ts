/**
 * UTM URL Builder Utilities
 *
 * Functions for building URLs with UTM parameters and resolving placeholders.
 */

import { withoutReleaseKey } from '@/lib/share/without-release-key';
import { logger } from '@/lib/utils/logger';
import type {
  UTMBuildOptions,
  UTMBuildResult,
  UTMContext,
  UTMParams,
  UTMPlaceholder,
} from './types';

const UTM_PARAM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
] as const;

export type PartialUTMParams = Partial<
  Record<(typeof UTM_PARAM_KEYS)[number], string>
>;

function normalizeUTMParamValue(
  value: string | null | undefined
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Pattern to match UTM placeholders like {{release_slug}}
 */
const PLACEHOLDER_PATTERN = /\{\{([a-z_]+)\}\}/g;

/**
 * Map placeholder names to context property names
 */
const PLACEHOLDER_TO_CONTEXT: Record<string, keyof UTMContext> = {
  release_slug: 'releaseSlug',
  release_title: 'releaseTitle',
  artist_name: 'artistName',
  release_date: 'releaseDate',
};

/**
 * Resolve a single placeholder value from context
 */
function resolvePlaceholder(
  placeholder: UTMPlaceholder,
  context: Partial<UTMContext>
): string | undefined {
  // Extract the key from {{key}} format
  const key = placeholder.replaceAll(/\{\{|\}\}/g, '');
  const contextKey = PLACEHOLDER_TO_CONTEXT[key];

  if (contextKey && contextKey in context) {
    const value = context[contextKey];
    return typeof value === 'string' ? value : undefined;
  }

  return undefined;
}

/**
 * Resolve all placeholders in a string
 * Returns the resolved string and whether any placeholders were unresolved
 */
function resolveString(
  value: string,
  context: Partial<UTMContext>
): { resolved: string; hasUnresolved: boolean } {
  let hasUnresolved = false;

  const resolved = value.replaceAll(PLACEHOLDER_PATTERN, match => {
    const replacement = resolvePlaceholder(match as UTMPlaceholder, context);
    if (replacement === undefined) {
      hasUnresolved = true;
      return match; // Keep original placeholder if unresolved
    }
    return replacement;
  });

  return { resolved, hasUnresolved };
}

/**
 * Resolve all placeholders in UTM params
 */
export function resolveUTMParams(
  params: UTMParams,
  context: Partial<UTMContext>
): { resolvedParams: UTMParams; hasUnresolvedPlaceholders: boolean } {
  let hasUnresolvedPlaceholders = false;

  const resolveParam = (value: string | undefined): string | undefined => {
    if (!value) return value;
    const { resolved, hasUnresolved } = resolveString(value, context);
    if (hasUnresolved) hasUnresolvedPlaceholders = true;
    return resolved;
  };

  const resolvedParams: UTMParams = {
    utm_source: resolveParam(params.utm_source) ?? params.utm_source,
    utm_medium: resolveParam(params.utm_medium) ?? params.utm_medium,
    utm_campaign: resolveParam(params.utm_campaign),
    utm_content: resolveParam(params.utm_content),
    utm_term: resolveParam(params.utm_term),
  };

  return { resolvedParams, hasUnresolvedPlaceholders };
}

/**
 * Convert a string to URL-safe slug format
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replaceAll(/[^\w\s-]/g, '') // Remove non-word chars except spaces and hyphens
    .replaceAll(/\s+/g, '-') // Replace spaces with hyphens
    .replaceAll(/-{2,}/g, '-') // Replace multiple hyphens with single hyphen
    .replace(/^-+/, '') // Trim hyphens from start
    .replace(/-+$/, ''); // Trim hyphens from end
}

/**
 * Build a URL with UTM parameters
 *
 * @example
 * ```ts
 * const result = buildUTMUrl({
 *   url: 'https://example.com/release',
 *   params: {
 *     utm_source: 'instagram',
 *     utm_medium: 'social',
 *     utm_campaign: '{{release_slug}}',
 *     utm_content: 'story',
 *   },
 *   context: { releaseSlug: 'my-new-single' },
 * });
 * // result.url = 'https://example.com/release?utm_source=instagram&utm_medium=social&utm_campaign=my-new-single&utm_content=story'
 * ```
 */
export function buildUTMUrl(options: UTMBuildOptions): UTMBuildResult {
  const { url, params, context = {}, includeEmpty = false } = options;

  // Resolve placeholders
  const { resolvedParams, hasUnresolvedPlaceholders } = resolveUTMParams(
    params,
    context
  );

  // Build URL
  const urlObj = new URL(url);
  urlObj.searchParams.delete('key');

  // Add UTM parameters in standard order
  const paramOrder: (keyof UTMParams)[] = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
  ];

  for (const key of paramOrder) {
    const value = resolvedParams[key];
    if (value || includeEmpty) {
      if (value) {
        urlObj.searchParams.set(key, value);
      }
    }
  }

  return {
    url: urlObj.toString(),
    resolvedParams,
    hasUnresolvedPlaceholders,
  };
}

/**
 * Build a URL string with UTM parameters (convenience function)
 * Returns just the URL string, throws if there are unresolved placeholders
 */
export function buildUTMUrlString(options: UTMBuildOptions): string {
  const result = buildUTMUrl(options);

  if (result.hasUnresolvedPlaceholders) {
    logger.warn(
      'Some placeholders could not be resolved:',
      options.params,
      'UTM'
    );
  }

  return result.url;
}

/**
 * Parse UTM parameters from a URL
 */
export function parseUTMParams(url: string): Partial<UTMParams> {
  try {
    const urlObj = new URL(url);
    return {
      utm_source: urlObj.searchParams.get('utm_source') ?? undefined,
      utm_medium: urlObj.searchParams.get('utm_medium') ?? undefined,
      utm_campaign: urlObj.searchParams.get('utm_campaign') ?? undefined,
      utm_content: urlObj.searchParams.get('utm_content') ?? undefined,
      utm_term: urlObj.searchParams.get('utm_term') ?? undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Extract UTM parameters from URLSearchParams.
 */
export function extractUTMParams(
  searchParams: URLSearchParams
): PartialUTMParams {
  return UTM_PARAM_KEYS.reduce<PartialUTMParams>((acc, key) => {
    const value = normalizeUTMParamValue(searchParams.get(key));
    if (value) {
      acc[key] = value;
    }
    return acc;
  }, {});
}

/** Attribution stamped on smart-link DSP handoffs when the visit carried none. */
export const SMART_LINK_DEFAULT_UTM_PARAMS: Readonly<PartialUTMParams> =
  Object.freeze({ utm_source: 'jovie' });

/**
 * One attribution rule for every outbound smart-link DSP navigation (explicit
 * tap, remembered-provider redirect, `?dsp=` redirect): forward the visit's
 * own UTM params when present, otherwise stamp the Jovie default.
 */
export function resolveSmartLinkOutboundUtmParams(
  searchParams: URLSearchParams,
  defaults: PartialUTMParams = SMART_LINK_DEFAULT_UTM_PARAMS
): PartialUTMParams {
  const current = extractUTMParams(searchParams);
  return Object.keys(current).length > 0 ? current : { ...defaults };
}

/**
 * Append UTM parameters to a URL while preserving existing query params.
 */
export function appendUTMParamsToUrl(
  destination: string,
  utmParams: PartialUTMParams
): string {
  const url = withoutReleaseKey(destination);
  const normalizedEntries = UTM_PARAM_KEYS.map(
    key => [key, normalizeUTMParamValue(utmParams[key])] as const
  ).filter(([, value]) => Boolean(value));

  if (normalizedEntries.length === 0) {
    return url;
  }

  const isAbsoluteUrl = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(url);
  const baseUrl = 'https://jovie.local';
  const urlObj = new URL(url, isAbsoluteUrl ? undefined : baseUrl);
  for (const [key, value] of normalizedEntries) {
    if (value) {
      urlObj.searchParams.set(key, value);
    }
  }

  if (isAbsoluteUrl) {
    return urlObj.toString();
  }

  return `${urlObj.pathname}${urlObj.search}${urlObj.hash}`;
}

/**
 * Check if a URL already has UTM parameters
 */
export function hasUTMParams(url: string): boolean {
  try {
    const urlObj = new URL(url);
    return (
      urlObj.searchParams.has('utm_source') ||
      urlObj.searchParams.has('utm_medium') ||
      urlObj.searchParams.has('utm_campaign')
    );
  } catch {
    return false;
  }
}

/**
 * Strip UTM parameters from a URL
 */
export function stripUTMParams(url: string): string {
  try {
    const urlObj = new URL(url);
    urlObj.searchParams.delete('utm_source');
    urlObj.searchParams.delete('utm_medium');
    urlObj.searchParams.delete('utm_campaign');
    urlObj.searchParams.delete('utm_content');
    urlObj.searchParams.delete('utm_term');
    return urlObj.toString();
  } catch {
    return url;
  }
}

/**
 * Validate UTM parameters
 * Returns an object with validation errors (empty if valid)
 */
export function validateUTMParams(
  params: Partial<UTMParams>
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!params.utm_source?.trim()) {
    errors.utm_source = 'Source is required';
  } else if (params.utm_source.length > 100) {
    errors.utm_source = 'Source must be 100 characters or less';
  } else if (!/^[a-zA-Z0-9_-]+$/.test(params.utm_source)) {
    errors.utm_source =
      'Source can only contain letters, numbers, underscores, and hyphens';
  }

  if (!params.utm_medium?.trim()) {
    errors.utm_medium = 'Medium is required';
  } else if (params.utm_medium.length > 100) {
    errors.utm_medium = 'Medium must be 100 characters or less';
  } else if (!/^[a-zA-Z0-9_-]+$/.test(params.utm_medium)) {
    errors.utm_medium =
      'Medium can only contain letters, numbers, underscores, and hyphens';
  }

  if (params.utm_campaign && params.utm_campaign.length > 200) {
    errors.utm_campaign = 'Campaign must be 200 characters or less';
  }

  if (params.utm_content && params.utm_content.length > 200) {
    errors.utm_content = 'Content must be 200 characters or less';
  }

  if (params.utm_term && params.utm_term.length > 200) {
    errors.utm_term = 'Term must be 200 characters or less';
  }

  return errors;
}

/**
 * Format UTM params for display (human-readable)
 */
export function formatUTMParamsForDisplay(params: UTMParams): string {
  const parts: string[] = [];

  if (params.utm_source) parts.push(`source: ${params.utm_source}`);
  if (params.utm_medium) parts.push(`medium: ${params.utm_medium}`);
  if (params.utm_campaign) parts.push(`campaign: ${params.utm_campaign}`);
  if (params.utm_content) parts.push(`content: ${params.utm_content}`);
  if (params.utm_term) parts.push(`term: ${params.utm_term}`);

  return parts.join(' · ');
}

/**
 * Create UTM params from simple source/medium
 */
export function createSimpleUTMParams(
  source: string,
  medium: string,
  campaign?: string
): UTMParams {
  return {
    // Guard against undefined values to prevent runtime errors
    utm_source: (source ?? '').toLowerCase().replaceAll(/\s+/g, '_'),
    utm_medium: (medium ?? '').toLowerCase().replaceAll(/\s+/g, '_'),
    utm_campaign: campaign,
  };
}

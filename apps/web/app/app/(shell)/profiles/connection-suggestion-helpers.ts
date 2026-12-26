import type { ProfileSuggestion } from '@/app/api/suggestions/route';
import { fetchWithTimeout } from '@/lib/queries';
import type { ProfileWorkspaceRow, ProfileWorkspaceSurfaceRow } from './data';

export type ConnectionSuggestion = ProfileSuggestion & {
  readonly type: 'dsp_match' | 'social_link';
  readonly externalUrl: string;
};

export interface SuggestionActionError {
  readonly suggestionId: string;
  readonly message: string;
}

export interface SuggestedConnectionGroup {
  readonly id: string;
  readonly identity: string;
  readonly suggestions: readonly ConnectionSuggestion[];
}

export interface SuggestionsApiResponse {
  readonly success: boolean;
  readonly suggestions?: ProfileSuggestion[];
  readonly error?: string;
}

export interface SuggestionMutationResponse {
  readonly success?: boolean;
  readonly error?: string;
}

export interface IdentityDecisionResponse {
  readonly ok: boolean;
  readonly error?: string;
}

export type IdentityDecision = 'yes' | 'no' | 'unsure';

export type SuggestionAction = 'accept' | 'reject';

export const CONNECTION_SUGGESTION_PLATFORM_PRIORITY: Readonly<
  Record<string, number>
> = {
  instagram: 0,
  tiktok: 1,
  youtube: 2,
  twitter: 3,
  x: 3,
  facebook: 4,
  spotify: 10,
  apple_music: 11,
  youtube_music: 12,
  soundcloud: 13,
  bandcamp: 14,
};

export const SUGGESTED_QUEUE_FOCUS_TARGET = 'suggested-connections-region';
export function compactUrlDisplay(value: string): string {
  try {
    const url = new URL(value);
    const path = url.pathname
      .split('/')
      .findLast(segment => segment.length > 0)
      ?.replace(/^@/, '');
    if (path) return `@${path}`;
    return url.hostname.replace(/^www\./, '');
  } catch {
    return value;
  }
}

export function suggestionIdentity(suggestion: ConnectionSuggestion): string {
  const title = suggestion.title.trim();
  if (title) return title;
  if (suggestion.externalUrl) return compactUrlDisplay(suggestion.externalUrl);
  return suggestion.platformLabel;
}

export function suggestionIdentityKey(
  suggestion: ConnectionSuggestion
): string {
  return suggestionIdentity(suggestion).trim().toLowerCase().replace(/^@/, '');
}

export function suggestionContext(suggestion: ConnectionSuggestion): string {
  return (
    suggestion.subtitle || 'Check this page before adding it to your profile.'
  );
}

export function sortConnectionSuggestions(
  suggestions: readonly ConnectionSuggestion[]
): ConnectionSuggestion[] {
  return [...suggestions].sort((left, right) => {
    const identityDifference = suggestionIdentityKey(left).localeCompare(
      suggestionIdentityKey(right)
    );
    if (identityDifference !== 0) return identityDifference;

    const platformDifference =
      (CONNECTION_SUGGESTION_PLATFORM_PRIORITY[left.platform] ?? 50) -
      (CONNECTION_SUGGESTION_PLATFORM_PRIORITY[right.platform] ?? 50);
    if (platformDifference !== 0) return platformDifference;

    return (right.confidence ?? 0) - (left.confidence ?? 0);
  });
}

export function groupConnectionSuggestions(
  suggestions: readonly ConnectionSuggestion[]
): SuggestedConnectionGroup[] {
  const groups = new Map<string, SuggestedConnectionGroup>();

  for (const suggestion of sortConnectionSuggestions(suggestions)) {
    const identity = suggestionIdentity(suggestion);
    const id = suggestionIdentityKey(suggestion) || suggestion.id;
    const existing = groups.get(id);
    groups.set(id, {
      id,
      identity,
      suggestions: existing
        ? [...existing.suggestions, suggestion]
        : [suggestion],
    });
  }

  return [...groups.values()];
}

export function suggestionActionEndpoint(
  suggestion: ConnectionSuggestion,
  action: SuggestionAction
): string {
  if (suggestion.type === 'dsp_match') {
    return `/api/dsp/matches/${encodeURIComponent(suggestion.id)}/${
      action === 'accept' ? 'confirm' : 'reject'
    }`;
  }

  return `/api/suggestions/social-links/${encodeURIComponent(suggestion.id)}/${
    action === 'accept' ? 'approve' : 'reject'
  }`;
}

export function suggestionFocusKey(
  suggestionId: string,
  action: SuggestionAction
): string {
  return `${suggestionId}:${action}`;
}

export function findNextSuggestionFocusTarget(
  suggestions: readonly ConnectionSuggestion[],
  suggestionId: string
): string {
  const index = suggestions.findIndex(
    suggestion => suggestion.id === suggestionId
  );
  const nextSuggestion = suggestions[index + 1] ?? suggestions[index - 1];
  return nextSuggestion
    ? suggestionFocusKey(nextSuggestion.id, 'accept')
    : SUGGESTED_QUEUE_FOCUS_TARGET;
}

export function suggestionToAcceptedRow(
  suggestion: ConnectionSuggestion
): ProfileWorkspaceSurfaceRow {
  return {
    id: `accepted:${suggestion.type}:${suggestion.id}`,
    rowType: 'surface',
    kind: suggestion.type === 'dsp_match' ? 'dsp' : 'social',
    platform: suggestion.platform,
    label: suggestion.platformLabel || suggestion.platform,
    handle:
      suggestion.type === 'social_link' ? suggestionIdentity(suggestion) : null,
    url: suggestion.externalUrl,
    trackedUrl: null,
    qualificationStatus: 'qualified',
    isOfficial: true,
    monitoringState: 'unavailable',
    rank: null,
    previousRank: null,
    lastObservedAt: null,
  };
}
export function describeSuggestionCount(
  count: number | null,
  loading: boolean
): string {
  if (loading) return 'Checking saved suggestions.';
  if (count === null)
    return 'Could not load suggestions. Open review to retry.';
  if (count === 0) return 'No suggested profiles are waiting for review.';
  return `${count} suggested ${count === 1 ? 'profile' : 'profiles'} to review.`;
}

export async function fetchConnectionSuggestions(
  profileId: string,
  signal?: AbortSignal
): Promise<ConnectionSuggestion[]> {
  const data = await fetchWithTimeout<SuggestionsApiResponse>(
    `/api/suggestions?profileId=${encodeURIComponent(profileId)}`,
    { signal }
  );

  if (!data.success) {
    throw new Error(data.error ?? 'Failed to load suggestions');
  }

  return (data.suggestions ?? []).filter(isConnectionSuggestion);
}

function isConnectionSuggestion(
  suggestion: ProfileSuggestion
): suggestion is ConnectionSuggestion {
  return (
    (suggestion.type === 'dsp_match' || suggestion.type === 'social_link') &&
    typeof suggestion.externalUrl === 'string' &&
    suggestion.externalUrl.trim().length > 0
  );
}

export function connectionDisplayUrl(row: ProfileWorkspaceRow): string {
  return row.rowType === 'surface' && row.kind === 'social'
    ? (row.trackedUrl ?? row.url)
    : row.url;
}

export function connectionUrlDisplay(row: ProfileWorkspaceRow): string {
  const displayUrl = connectionDisplayUrl(row);
  if (row.handle && displayUrl === row.url) return row.handle;
  try {
    const url = new URL(displayUrl);
    const host = url.hostname.replace(/^www\./, '');
    const path = url.pathname.replace(/^\/+|\/+$/g, '');
    if (!path) return host;
    try {
      return `${host} · ${decodeURIComponent(path)}`;
    } catch {
      return `${host} · ${path}`;
    }
  } catch {
    return displayUrl;
  }
}

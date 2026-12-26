import { WIDGET_COMPLETION_ACTIONS } from '@/lib/chat/onboarding-script/widget-events';
import type { PersistedToolEvent } from '@/lib/chat/tool-events';
import { decodeToolEvents } from '@/lib/chat/tool-events';
import {
  type InterviewSignal,
  interviewSignalSchema,
} from '@/lib/chat/tools/onboarding-signals';
import {
  type OnboardingCatalogPreview,
  readOnboardingCatalogPreview,
} from '@/lib/onboarding/catalog-preview';
import {
  type OnboardingProfileDraft,
  readOnboardingProfileDraft,
} from '@/lib/onboarding/profile-draft';
import { normalizeUsername, validateUsername } from '@/lib/validation/username';

export interface ClaimedOnboardingArtist {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly imageUrl: string | null;
  readonly followers: number | null;
  readonly approvalFixture?: true;
  readonly popularity: number | null;
  readonly genres: readonly string[];
}

export interface ClaimedOnboardingState {
  readonly scratchName?: string;
  readonly profileDraft?: OnboardingProfileDraft | null;
  readonly catalogPreview?: OnboardingCatalogPreview | null;
  readonly artist: ClaimedOnboardingArtist | null;
  readonly handle: string | null;
  readonly socialLinks: readonly string[];
  readonly interviewSignals: readonly InterviewSignal[];
}

export interface ClaimedOnboardingMessageRow {
  readonly toolCalls: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function safeSpotifyArtistUrl(url: unknown, id: string): string {
  const fallback = `https://open.spotify.com/artist/${encodeURIComponent(id)}`;
  const candidate = asString(url);
  if (!candidate) return fallback;

  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'open.spotify.com' &&
      parsed.pathname.startsWith('/artist/')
    ) {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }

  return fallback;
}

function cleanHandle(value: unknown): string | null {
  const raw = asString(value);
  if (!raw) return null;
  const normalized = normalizeUsername(raw.replace(/^@/, ''));
  return validateUsername(normalized).isValid ? normalized : null;
}

function readArtist(
  output: Record<string, unknown>
): ClaimedOnboardingArtist | null {
  if (output.action !== 'spotify_artist_confirmed') return null;
  const artist = isRecord(output.artist) ? output.artist : null;
  const id = asString(artist?.id) ?? asString(output.spotifyArtistId);
  const name = asString(artist?.name);
  if (!id || !name) return null;

  const genres = Array.isArray(artist?.genres)
    ? artist.genres.filter(
        (genre): genre is string =>
          typeof genre === 'string' && genre.trim().length > 0
      )
    : [];

  return {
    id,
    name,
    url: safeSpotifyArtistUrl(artist?.url, id),
    imageUrl: asString(artist?.imageUrl),
    followers: asFiniteNumber(artist?.followers),
    ...(isRecord(output.metrics) &&
    output.metrics.source === 'tool_output' &&
    output.metrics.spotifyFollowers === 75_000
      ? { approvalFixture: true as const }
      : {}),
    popularity: asFiniteNumber(artist?.popularity),
    genres,
  };
}

function readInterviewSignal(
  event: PersistedToolEvent
): InterviewSignal | null {
  if (event.toolName !== 'recordInterviewSignal') return null;

  const outputSignal = isRecord(event.output) ? event.output.signal : undefined;
  const rawSignal = outputSignal ?? event.input;
  const parsed = interviewSignalSchema.safeParse(rawSignal);
  return parsed.success ? parsed.data : null;
}

export function deriveClaimedOnboardingStateFromToolEvents(
  events: readonly PersistedToolEvent[]
): ClaimedOnboardingState {
  let scratchName: string | null = null;
  let artist: ClaimedOnboardingArtist | null = null;
  let catalogPreview: OnboardingCatalogPreview | null = null;
  let confirmedHandle: string | null = null;
  let suggestedHandle: string | null = null;
  const socialLinks: string[] = [];
  const interviewSignals: InterviewSignal[] = [];
  let profileDraft: OnboardingProfileDraft | null = null;

  for (const event of events) {
    const output = isRecord(event.output) ? event.output : null;

    if (output) {
      profileDraft = readOnboardingProfileDraft(output) ?? profileDraft;
      const nextArtist = readArtist(output);
      if (nextArtist) {
        scratchName = null;
        artist = nextArtist;
        catalogPreview =
          readOnboardingCatalogPreview(output.catalog) ??
          readOnboardingCatalogPreview(output.catalogPreview);
      }

      // "Not me", then no Spotify: the rejected artist is never claimed.
      if (output.action === WIDGET_COMPLETION_ACTIONS.SPOTIFY_SKIPPED) {
        scratchName = asString(output.scratchName);
        artist = null;
        catalogPreview = null;
      }

      if (output.action === WIDGET_COMPLETION_ACTIONS.HANDLE_CONFIRMED) {
        confirmedHandle = cleanHandle(output.handle) ?? confirmedHandle;
      } else if (
        output.action === 'check_handle' &&
        output.available !== false
      ) {
        suggestedHandle = cleanHandle(output.handle) ?? suggestedHandle;
      }

      if (output.action === 'propose_social_link') {
        const url = asString(output.url);
        if (url) socialLinks.push(url);
      }
    }

    const signal = readInterviewSignal(event);
    if (signal) interviewSignals.push(signal);
  }

  return {
    ...(scratchName ? { scratchName } : {}),
    ...(profileDraft ? { profileDraft } : {}),
    ...(catalogPreview ? { catalogPreview } : {}),
    artist,
    handle: confirmedHandle ?? suggestedHandle,
    socialLinks: Array.from(
      new Set([
        ...socialLinks,
        ...(profileDraft?.selectedSource
          ? [profileDraft.selectedSource.url]
          : []),
      ])
    ),
    interviewSignals,
  };
}

export function deriveClaimedOnboardingStateFromMessageRows(
  rows: readonly ClaimedOnboardingMessageRow[]
): ClaimedOnboardingState {
  return deriveClaimedOnboardingStateFromToolEvents(
    rows.flatMap(row => decodeToolEvents(row.toolCalls).events)
  );
}

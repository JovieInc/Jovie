import 'server-only';
import { type ToolSet, tool, type UIMessage } from 'ai';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { recordArtistOfferStage } from '@/lib/acquisition/artist-offer-funnel.server';
import { recordFunnelStep } from '@/lib/analytics/signup-funnel.server';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import type {
  OnboardingAction,
  OnboardingActionKind,
} from '@/lib/chat/onboarding-actions';
import { TOOL_SCHEMAS } from '@/lib/chat/tool-schemas';
import {
  type AccessDecision,
  decideOnboardingAccess,
} from '@/lib/chat/tools/onboarding-access-eval';
import {
  type InterviewSignal,
  interviewSignalSchema,
} from '@/lib/chat/tools/onboarding-signals';
import { captureOnboardingWant } from '@/lib/chat/tools/onboarding-want-capture';
import {
  type CanonicalArtistMetrics,
  normalizeArtistMetrics,
} from '@/lib/onboarding/canonical-metrics';
import {
  type OnboardingCatalogPreview,
  readOnboardingCatalogPreview,
} from '@/lib/onboarding/catalog-preview';
import { fetchOnboardingCatalogPreview } from '@/lib/onboarding/catalog-preview.server';
import {
  buildSpotifyEnrichedFacts,
  spotifyEnrichmentSubjectId,
} from '@/lib/onboarding/enrichment-facts';
import {
  type HandleAvailabilityResult,
  normalizeHandleCandidate,
  toHandleAvailabilityResult,
} from '@/lib/onboarding/handle-availability';
import {
  type OnboardingProfileDraft,
  readOnboardingProfileDraft,
} from '@/lib/onboarding/profile-draft';
import { parseSocialLinkInput } from '@/lib/onboarding/social-link-parse';
import type { EnrichedFact } from '@/lib/profile-facts/enrichment';
import { buildSpotifyArtistUrl, getSpotifyArtist } from '@/lib/spotify';
import { ACQUISITION_COOKIE_NAME } from '@/lib/tracking/consent';
import { logger } from '@/lib/utils/logger';
import type {
  GoldenPathAdmissionReason,
  GoldenPathVerdict,
} from '@/lib/waitlist/golden-path-admission';

/**
 * Onboarding tool execute closures.
 *
 * These are server-side closures the LLM calls during the onboarding chat.
 * They return structured payloads the onboarding UI cards render.
 *
 * Implementation strategy by tool type:
 *
 *   Deterministic (real logic now):
 *     - recordInterviewSignal  → appends to accumulator; logs unmet wants
 *     - proposeNextStep        → runs decideOnboardingAccess against accumulator
 *
 *   Pass-throughs to existing APIs (real logic now):
 *     - searchSpotifyArtist    → emits a marker for client-side popout (the
 *                                client already calls /api/spotify/search via
 *                                WaitlistSpotifySearch's hook; the tool just
 *                                signals "show the picker, optionally pre-filled")
 *     - checkHandle            → ditto for /api/handle/check
 *
 *   UI-coordination markers:
 *     - confirmSpotifyArtist   → records the picked artist id on the
 *                                accumulator and fetches Spotify enrichment
 *     - proposeCheckout        → emits the route-handoff marker
 *
 *   Reused from authenticated chat:
 *     - proposeSocialLink      → same tool as in-app chat
 */

/**
 * Per-request state accumulator. The handler creates one instance per turn
 * and threads it through the tool closures so they can share state (e.g.
 * recordInterviewSignal writes; proposeNextStep reads).
 *
 * Keep this state request-local; durable onboarding session state is handled
 * outside the per-turn tool accumulator.
 */
export interface OnboardingTurnState {
  /** Server-persisted interview; public evidence never grants ownership/access. */
  profileDraft?: OnboardingProfileDraft | null;
  projectAction?: (
    requested: OnboardingActionKind,
    decision: AccessDecision,
    checkoutHref?: string
  ) => OnboardingAction | null;
  sessionId: string;
  /** DB-backed controlled-access state resolved once by the request handler. */
  accessControlled: boolean;
  /** Golden-path verdict for this turn; null holds the artist (fail closed). */
  goldenPathVerdict?: GoldenPathVerdict | null;
  goldenPathHold?: GoldenPathAdmissionReason | null;
  /** Set when confirmSpotifyArtist is called. */
  spotifyArtistId: string | null;
  /**
   * First public profile link the visitor gave (propose_social_link). Under
   * limited access it qualifies non-artists for Reserve (Tim 2026-09-29).
   */
  publicProfileUrl: string | null;
  /** Set after confirmSpotifyArtist enrichment. */
  spotifyArtistName: string | null;
  spotifyImageUrl: string | null;
  spotifyGenres: string[];
  spotifyPopularity: number | null;
  /**
   * Canonical Spotify follower count. Always derived via
   * `normalizeArtistMetrics` — never dual-sourced against monthly listeners.
   */
  spotifyFollowers: number | null;
  /** Full metrics snapshot for UI surfaces that need source/updatedAt. */
  artistMetrics: CanonicalArtistMetrics | null;
  /** JOV-9758: newest public releases shown in the preview before pricing. */
  catalogPreview?: OnboardingCatalogPreview | null;
  /** Append-only log of recordInterviewSignal calls within this turn. */
  signals: InterviewSignal[];
  /** Cumulative LLM turn count (1-indexed). Drives the proposeNextStep eval. */
  turnCount: number;
}

type OnboardingToolPart = UIMessage['parts'][number] & {
  readonly toolName?: string;
  readonly input?: unknown;
  readonly output?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getToolName(part: OnboardingToolPart): string | null {
  if (typeof part.toolName === 'string') return part.toolName;
  return typeof part.type === 'string' && part.type.startsWith('tool-')
    ? part.type.slice('tool-'.length)
    : null;
}

function getToolParts(message: UIMessage): readonly OnboardingToolPart[] {
  return (message.parts ?? []).filter((part): part is OnboardingToolPart => {
    const toolName = getToolName(part as OnboardingToolPart);
    return Boolean(toolName);
  });
}

function restoreArtistFromOutput(
  state: OnboardingTurnState,
  output: Record<string, unknown>
): void {
  if (output.action !== 'spotify_artist_confirmed') return;
  const artist = isRecord(output.artist) ? output.artist : null;
  state.spotifyArtistId =
    typeof output.spotifyArtistId === 'string'
      ? output.spotifyArtistId
      : typeof artist?.id === 'string'
        ? artist.id
        : state.spotifyArtistId;
  state.spotifyArtistName =
    typeof artist?.name === 'string' ? artist.name : state.spotifyArtistName;
  state.spotifyImageUrl =
    typeof artist?.imageUrl === 'string'
      ? artist.imageUrl
      : state.spotifyImageUrl;

  // Prefer embedded metrics snapshot; fall back to loose artist fields.
  // Always go through normalizeArtistMetrics so followers ≠ monthly listeners.
  const metricsRecord = isRecord(output.metrics)
    ? output.metrics
    : isRecord(artist?.metrics)
      ? artist.metrics
      : null;
  const preservedSource =
    metricsRecord && typeof metricsRecord.source === 'string'
      ? (metricsRecord.source as CanonicalArtistMetrics['source'])
      : 'tool_output';
  const metrics = normalizeArtistMetrics(
    metricsRecord ?? {
      followers: artist?.followers,
      spotifyFollowers: artist?.spotifyFollowers,
      monthlyListeners: artist?.monthlyListeners,
      monthly_listeners: artist?.monthly_listeners,
    },
    {
      source: preservedSource,
      updatedAt:
        metricsRecord && typeof metricsRecord.updatedAt === 'string'
          ? metricsRecord.updatedAt
          : undefined,
    }
  );
  state.artistMetrics = metrics;
  state.spotifyFollowers = metrics.spotifyFollowers;
  state.catalogPreview =
    readOnboardingCatalogPreview(output.catalog) ?? state.catalogPreview;

  state.spotifyPopularity =
    typeof artist?.popularity === 'number' && Number.isFinite(artist.popularity)
      ? artist.popularity
      : state.spotifyPopularity;
  state.spotifyGenres = Array.isArray(artist?.genres)
    ? artist.genres.filter(
        (genre): genre is string =>
          typeof genre === 'string' && genre.trim().length > 0
      )
    : state.spotifyGenres;
}

function restoreInterviewSignal(
  state: OnboardingTurnState,
  part: OnboardingToolPart
): void {
  if (getToolName(part) !== 'recordInterviewSignal') return;
  const output = isRecord(part.output) ? part.output : null;
  const rawSignal = output?.signal ?? part.input;
  const parsed = interviewSignalSchema.safeParse(rawSignal);
  if (parsed.success) {
    state.signals.push(parsed.data);
  }
}

export function createOnboardingTurnState(input: {
  sessionId: string;
  turnCount: number;
  accessControlled?: boolean;
  goldenPathVerdict?: GoldenPathVerdict | null;
  goldenPathHold?: GoldenPathAdmissionReason | null;
  messages?: readonly UIMessage[];
}): OnboardingTurnState {
  const state: OnboardingTurnState = {
    sessionId: input.sessionId,
    accessControlled: input.accessControlled ?? false,
    goldenPathVerdict: input.goldenPathVerdict ?? null,
    goldenPathHold: input.goldenPathHold ?? null,
    spotifyArtistId: null,
    publicProfileUrl: null,
    spotifyArtistName: null,
    spotifyImageUrl: null,
    spotifyGenres: [],
    spotifyPopularity: null,
    spotifyFollowers: null,
    artistMetrics: null,
    signals: [],
    turnCount: input.turnCount,
  };

  if (input.messages) {
    deriveOnboardingTurnStateFromMessages(state, input.messages);
  }

  return state;
}

export function deriveOnboardingTurnStateFromMessages(
  state: OnboardingTurnState,
  messages: readonly UIMessage[]
): OnboardingTurnState {
  for (const message of messages) {
    for (const part of getToolParts(message)) {
      if (isRecord(part.output)) {
        state.profileDraft =
          readOnboardingProfileDraft(part.output) ?? state.profileDraft;
        if (state.profileDraft?.selectedSource)
          state.publicProfileUrl = state.profileDraft.selectedSource.url;
        restoreArtistFromOutput(state, part.output);
        if (
          part.output.action === 'propose_social_link' &&
          typeof part.output.url === 'string' &&
          !state.publicProfileUrl
        ) {
          state.publicProfileUrl = part.output.url;
        }
      }
      restoreInterviewSignal(state, part);
    }
  }

  return state;
}

export interface NextStepCardPayload {
  readonly action: 'propose_next_step';
  readonly decision: AccessDecision;
}

export interface ConfirmSpotifyArtistOutput {
  readonly action: 'spotify_artist_confirmed';
  readonly spotifyArtistId: string;
  readonly subjectId: string | null;
  readonly enrichedFacts: readonly EnrichedFact[];
  readonly artist: {
    readonly id: string;
    readonly name: string;
    readonly url: string;
    readonly imageUrl: string | null;
    /** @deprecated Prefer metrics.spotifyFollowers — kept for rehydration. */
    readonly followers: number | null;
    readonly popularity: number | null;
    readonly genres: readonly string[];
    readonly metrics: CanonicalArtistMetrics;
  } | null;
  /** Top-level metrics mirror for consumers that do not unwrap artist. */
  readonly metrics: CanonicalArtistMetrics | null;
  /** JOV-9758: the artist's real catalog for the preview, before pricing. */
  readonly catalog?: OnboardingCatalogPreview | null;
  readonly summary: string;
}

export interface CheckHandleOutput {
  readonly action: 'check_handle';
  readonly handle: string;
  readonly availability: HandleAvailabilityResult;
  readonly summary: string;
}

export interface ProposeSocialLinkOutput {
  readonly action: 'propose_social_link';
  readonly url: string | null;
  readonly parseOk: boolean;
  readonly reason?: string;
  readonly platform?: string;
  readonly summary: string;
}

/**
 * Shared confirm-artist implementation: record the pick on the turn state,
 * fetch Spotify enrichment (best-effort), and return the card payload.
 * Called by both the LLM tool below and the deterministic fallback engine
 * (`lib/chat/onboarding-script/engine.ts`) so the two paths cannot drift.
 */
export async function buildConfirmSpotifyArtistOutput(
  spotifyArtistId: string,
  state: OnboardingTurnState
): Promise<ConfirmSpotifyArtistOutput> {
  state.spotifyArtistId = spotifyArtistId;
  state.spotifyArtistName = null;
  state.spotifyImageUrl = null;
  state.spotifyGenres = [];
  state.spotifyPopularity = null;
  state.spotifyFollowers = null;
  state.artistMetrics = null;
  state.catalogPreview = null;
  let artist: Awaited<ReturnType<typeof getSpotifyArtist>> = null;
  // Fetched alongside the artist; never throws (null on failure).
  const catalogPromise = fetchOnboardingCatalogPreview(spotifyArtistId);

  try {
    artist = await getSpotifyArtist(spotifyArtistId);
  } catch (error) {
    logger.warn('Onboarding Spotify artist enrichment failed', {
      error,
      spotifyArtistId,
    });
  }

  if (artist) {
    if (artist.id !== spotifyArtistId) {
      logger.warn('Onboarding enrichment provenance rejected', {
        reason: 'conflicting_identity',
      });
      return {
        action: 'spotify_artist_confirmed',
        spotifyArtistId,
        subjectId: spotifyEnrichmentSubjectId(spotifyArtistId),
        enrichedFacts: [],
        artist: null,
        metrics: null,
        summary:
          'Spotify artist selected; matching profile data is unavailable right now.',
      };
    }
    const metrics = normalizeArtistMetrics(
      {
        followersObject: artist.followers,
        followers: artist.followers?.total,
      },
      { source: 'spotify_api' }
    );
    state.spotifyArtistName = artist.name;
    state.spotifyImageUrl = artist.images?.[0]?.url ?? null;
    state.spotifyGenres = artist.genres ?? [];
    state.spotifyPopularity = artist.popularity ?? null;
    state.artistMetrics = metrics;
    state.spotifyFollowers = metrics.spotifyFollowers;
    const catalog = await catalogPromise;
    state.catalogPreview = catalog;
    if (catalog && catalog.releases.length > 0) {
      void recordCatalogPreviewShown();
    }

    return {
      action: 'spotify_artist_confirmed' as const,
      spotifyArtistId,
      subjectId: spotifyEnrichmentSubjectId(spotifyArtistId),
      enrichedFacts: buildSpotifyEnrichedFacts(
        {
          spotifyArtistId,
          returnedArtistId: artist.id,
          displayName: artist.name,
          metrics,
        },
        {
          onFailure: reason =>
            logger.warn('Onboarding enrichment provenance rejected', {
              reason,
            }),
        }
      ),
      artist: {
        id: artist.id,
        name: artist.name,
        url: buildSpotifyArtistUrl(artist.id),
        imageUrl: artist.images?.[0]?.url ?? null,
        followers: metrics.spotifyFollowers,
        popularity: artist.popularity ?? null,
        genres: artist.genres?.slice(0, 3) ?? [],
        metrics,
      },
      metrics,
      ...(catalog ? { catalog } : {}),
      summary:
        catalog && catalog.total > 0
          ? `${artist.name} matched on Spotify with ${catalog.total} releases. The preview shows the newest.`
          : `${artist.name} matched on Spotify.`,
    };
  }

  return {
    action: 'spotify_artist_confirmed' as const,
    spotifyArtistId,
    subjectId: spotifyEnrichmentSubjectId(spotifyArtistId),
    enrichedFacts: [],
    artist: null,
    metrics: null,
    summary: 'Spotify artist selected.',
  };
}

/**
 * JOV-9758 measurement: the preview now carries the artist's real catalog.
 * Anonymous funnel count plus the consented journey stage (p50/p95 timing).
 * Never throws and never blocks the turn.
 */
async function recordCatalogPreviewShown(): Promise<void> {
  await recordFunnelStep({
    funnel: 'artist_signup',
    step: 'catalog_preview',
    surface: 'onboarding',
  });
  try {
    const cookieStore = await cookies();
    await recordArtistOfferStage(
      cookieStore.get(ACQUISITION_COOKIE_NAME)?.value,
      'catalog-preview'
    );
  } catch {
    // No request cookie store (script engine tests): nothing to record.
  }
}

/** The artist the server already confirmed, rebuilt from turn state. */
export function echoConfirmedArtist(
  state: OnboardingTurnState
): ConfirmSpotifyArtistOutput | UnconfirmedArtistOutput {
  if (!state.spotifyArtistId) {
    return {
      action: 'spotify_artist_unconfirmed',
      summary:
        'No artist confirmed yet. Open the picker with searchSpotifyArtist; never guess an id.',
    };
  }
  const metrics = state.artistMetrics;
  return {
    action: 'spotify_artist_confirmed',
    spotifyArtistId: state.spotifyArtistId,
    subjectId: spotifyEnrichmentSubjectId(state.spotifyArtistId),
    enrichedFacts: buildSpotifyEnrichedFacts({
      spotifyArtistId: state.spotifyArtistId,
      returnedArtistId: state.spotifyArtistId,
      displayName: state.spotifyArtistName,
      metrics,
    }),
    artist: state.spotifyArtistName
      ? {
          id: state.spotifyArtistId,
          name: state.spotifyArtistName,
          url: buildSpotifyArtistUrl(state.spotifyArtistId),
          imageUrl: state.spotifyImageUrl,
          followers: state.spotifyFollowers,
          popularity: state.spotifyPopularity,
          genres: state.spotifyGenres.slice(0, 3),
          metrics:
            metrics ??
            normalizeArtistMetrics(
              { followers: state.spotifyFollowers },
              { source: 'tool_output' }
            ),
        }
      : null,
    metrics,
    ...(state.catalogPreview ? { catalog: state.catalogPreview } : {}),
    summary: state.spotifyArtistName
      ? `${state.spotifyArtistName} is already confirmed.`
      : 'Spotify artist selected; profile data is unavailable right now.',
  };
}

export interface UnconfirmedArtistOutput {
  readonly action: 'spotify_artist_unconfirmed';
  readonly summary: string;
}

export interface CheckoutCardPayload {
  readonly action: 'propose_checkout';
  readonly plan: 'free' | 'pro' | 'max' | null;
  /** Route to send the visitor to after chat onboarding. */
  readonly handoffUrl: string;
}

/**
 * Build the onboarding tool palette wired to a per-turn state accumulator.
 * Pass the result as the `tools` argument to `executeChatTurn`.
 */
export function buildOnboardingTools(state: OnboardingTurnState): ToolSet {
  const tools = {
    searchSpotifyArtist: tool({
      description: TOOL_SCHEMAS.searchSpotifyArtist.description,
      inputSchema: TOOL_SCHEMAS.searchSpotifyArtist.inputSchema,
      execute: async ({ query }) => {
        // The client renders the popout picker (reusing WaitlistSpotifySearch);
        // the actual /api/spotify/search call happens client-side via the
        // existing useArtistSearchQuery hook. The tool result is the trigger
        // marker the UI listens for.
        return {
          action: 'open_artist_picker' as const,
          query: query ?? null,
          summary: 'Pick the matching Spotify artist.',
        };
      },
    }),

    confirmSpotifyArtist: tool({
      description: TOOL_SCHEMAS.confirmSpotifyArtist.description,
      inputSchema: TOOL_SCHEMAS.confirmSpotifyArtist.inputSchema,
      // JOV-7134: the handler confirms the picker selection server-side from
      // its real id (metadata the model never sees). The model can only echo
      // that confirmation; it can never swap in or invent an artist id.
      execute: async () => echoConfirmedArtist(state),
    }),

    checkHandle: tool({
      description: TOOL_SCHEMAS.checkHandle.description,
      inputSchema: TOOL_SCHEMAS.checkHandle.inputSchema,
      execute: async ({ handle }) => {
        // Client-side rendering hits /api/handle/check for the live boolean.
        // Emit the canonical availability shell (requested handle only — never
        // a silent numbered swap). UI fills available via the shared helper.
        const normalized = normalizeHandleCandidate(handle);
        const availability = toHandleAvailabilityResult({
          handle: normalized,
          checking: true,
        });
        const payload: CheckHandleOutput = {
          action: 'check_handle',
          handle: normalized,
          availability,
          summary: `Checking @${normalized}.`,
        };
        return payload;
      },
    }),

    proposeSocialLink: tool({
      description: TOOL_SCHEMAS.proposeSocialLink.description,
      inputSchema: TOOL_SCHEMAS.proposeSocialLink.inputSchema,
      execute: async ({ url }) => {
        // Reject incomplete parses (e.g. bare instagram.com) so the rail and
        // artifacts never attach a host without an account path.
        const parsed = parseSocialLinkInput(url);
        if (!parsed.ok) {
          const payload: ProposeSocialLinkOutput = {
            action: 'propose_social_link',
            url: null,
            parseOk: false,
            reason: parsed.reason,
            platform: parsed.platform,
            summary: 'Link needs a full profile URL with account path.',
          };
          return payload;
        }
        const payload: ProposeSocialLinkOutput = {
          action: 'propose_social_link',
          url: parsed.url,
          parseOk: true,
          platform: parsed.platform,
          summary: 'Social link ready to review.',
        };
        return payload;
      },
    }),

    recordInterviewSignal: tool({
      description: TOOL_SCHEMAS.recordInterviewSignal.description,
      inputSchema: TOOL_SCHEMAS.recordInterviewSignal.inputSchema,
      execute: async (signal: z.infer<typeof interviewSignalSchema>) => {
        state.signals.push(signal);
        await captureOnboardingWant(state.sessionId, signal.want);
        // Silent in the UI; the accumulator feeds proposeNextStep this turn.
        return {
          action: 'signal_recorded' as const,
          signal,
          recordedAt: new Date().toISOString(),
          signalCount: state.signals.length,
          summary: 'Signal noted.',
        };
      },
    }),

    proposeNextStep: tool({
      description: TOOL_SCHEMAS.proposeNextStep.description,
      inputSchema: TOOL_SCHEMAS.proposeNextStep.inputSchema,
      execute: async () => {
        const decision = decideOnboardingAccess({
          activeRole: state.profileDraft?.activeRole,
          accessControlled: state.accessControlled,
          goldenPathVerdict: state.goldenPathVerdict,
          goldenPathHold: state.goldenPathHold,
          spotifyArtistId: state.spotifyArtistId,
          publicProfileUrl: state.publicProfileUrl,
          spotifyFollowers: state.spotifyFollowers,
          catalogReleases: state.catalogPreview?.total ?? null,
          metrics: state.artistMetrics,
          signals: state.signals,
          turnCount: state.turnCount,
        });
        if (decision.rationale === 'public_profile_required_for_waitlist') {
          return {
            action: 'propose_next_step' as const,
            decision,
            summary:
              'Ask where people find them today (a Spotify artist or any public profile link) before reserving.',
          };
        }
        const payload: NextStepCardPayload = {
          action: 'propose_next_step',
          decision,
          ...(state.projectAction
            ? {
                projectedAction:
                  decision.kind === 'needs_more_info'
                    ? null
                    : state.projectAction(
                        decision.kind === 'instant_access'
                          ? 'start_access'
                          : 'sign_in',
                        decision
                      ),
              }
            : {}),
        };
        return {
          ...payload,
          summary: `Next step: ${decision.kind.replaceAll('_', ' ')}.`,
        };
      },
    }),

    proposeCheckout: tool({
      description: TOOL_SCHEMAS.proposeCheckout.description,
      inputSchema: TOOL_SCHEMAS.proposeCheckout.inputSchema,
      execute: async ({ plan }) => {
        const decision = decideOnboardingAccess({
          activeRole: state.profileDraft?.activeRole,
          accessControlled: state.accessControlled,
          goldenPathVerdict: state.goldenPathVerdict,
          goldenPathHold: state.goldenPathHold,
          spotifyArtistId: state.spotifyArtistId,
          publicProfileUrl: state.publicProfileUrl,
          spotifyFollowers: state.spotifyFollowers,
          catalogReleases: state.catalogPreview?.total ?? null,
          metrics: state.artistMetrics,
          signals: state.signals,
          turnCount: state.turnCount,
        });
        if (
          decision.kind !== 'instant_access' ||
          (plan && !getPublicPriceClaim(plan).selfService) ||
          (state.projectAction && plan === 'free')
        )
          return {
            action: 'checkout_unavailable',
            summary:
              'Checkout is unavailable for the current access and offer state.',
          };
        const handoffUrl = plan
          ? `/onboarding/checkout?plan=${encodeURIComponent(plan)}`
          : '/onboarding/checkout';
        if (
          state.projectAction &&
          !state.projectAction('upgrade', decision, handoffUrl)
        ) {
          return {
            action: 'checkout_unavailable',
            summary:
              'Checkout is unavailable for the current account and profile.',
          };
        }
        const payload: CheckoutCardPayload = {
          action: 'propose_checkout',
          plan: plan ?? null,
          handoffUrl,
        };
        return { ...payload, summary: 'Checkout handoff ready.' };
      },
    }),
  } satisfies ToolSet;

  return tools;
}

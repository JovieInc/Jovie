import type { OnboardingTurnState } from './onboarding-tool-impls';
/**
 * Deterministic access-decision evaluator (JOV-2132 PR 2).
 *
 * This is NOT an LLM tool. It is a server function called by the
 * `proposeNextStep` tool to decide whether the visitor should:
 *
 *   - `instant_access` — Spotify/social audience has solid signal, route to checkout
 *   - `waitlist`       — qualifying signal too weak, defer with waitlist confirmation
 *   - `needs_more_info` — interview not complete enough to decide either way
 *
 * Keeping this deterministic prevents the LLM from owning the scoring logic
 * (which would let it hallucinate "you're getting instant access" without
 * the underlying signal). The LLM picks WHEN to evaluate; the server decides
 * WHAT the decision is.
 */

import {
  type MomTestDimension,
  type QualificationInput,
  qualificationReceipt,
} from '@/lib/acquisition/conversation-loop';
import {
  type CanonicalArtistMetrics,
  getDisplaySpotifyFollowers,
  normalizeArtistMetrics,
} from '@/lib/onboarding/canonical-metrics';
import {
  decideQualification,
  type QualificationDecision,
} from '@/lib/waitlist/decision';
import {
  decideGoldenPathAdmission,
  type GoldenPathAdmissionReason,
  type GoldenPathVerdict,
} from '@/lib/waitlist/golden-path-admission';
import {
  type AudienceBand,
  collapseInterviewSignals,
  type InterviewSignal,
  type InterviewSignalsMetadata,
  type ReleaseStage,
} from './onboarding-signals';

const URGENT_RELEASE_STAGES: ReadonlySet<ReleaseStage> = new Set([
  'pre_announce',
  'announced_unreleased',
  'just_released',
  'ongoing_rollout',
]);

/**
 * JOV-7144: map collapsed onboarding signals onto the shared Mom-Test
 * qualification contract (`lib/acquisition/conversation-loop.ts`) so
 * `/start` qualifies on the same dimensions as every other channel.
 * Self-reported audience size is evidence of current behavior only; it is
 * never proof on its own.
 */
export function toQualificationInput(
  signal: InterviewSignal
): QualificationInput {
  const tool = signal.currentTool;
  const urgent = signal.releaseStage
    ? URGENT_RELEASE_STAGES.has(signal.releaseStage)
    : false;
  const answers: QualificationInput['answers'] = {
    current_behavior:
      [signal.releaseStage, tool?.name].filter(Boolean).join('; ') || undefined,
    alternatives: tool?.name,
    pain: tool?.note ?? signal.objection?.text,
    urgency: urgent ? signal.releaseStage : undefined,
    desired_outcome: signal.freeNote,
  };
  return {
    answers,
    evidence: [],
    disqualifiers:
      signal.objection?.category === 'wrong_audience' ? ['wrong_audience'] : [],
    hasCurrentSpend: false,
    hasAuthority: true,
    hasConcreteUrgency: urgent,
  };
}

export type AccessDecisionKind =
  | 'instant_access'
  | 'waitlist'
  | 'needs_more_info';

export interface AccessDecisionInput {
  /** Collapsed view of all interview signal so far. */
  readonly signal: InterviewSignal;
  /** Server-resolved Spotify artist ID when confirmed. */
  readonly spotifyArtistId?: string | null;
  /**
   * Spotify follower count from confirmSpotifyArtist (if resolved).
   * Prefer `metrics` when available — this field is normalized either way.
   */
  readonly spotifyFollowers: number | null;
  /** Server-derived Spotify release count from catalog preview, if available. */
  readonly catalogReleases?: number | null;
  /** Optional canonical metrics snapshot (preferred over bare followers). */
  readonly metrics?: CanonicalArtistMetrics | null;
  /** Number of LLM turns observed so far. Used to break stuck loops. */
  readonly turnCount: number;
}

export interface AccessDecision {
  readonly kind: AccessDecisionKind;
  /** Short rationale for logging + UI surfaces. Not user-facing copy. */
  readonly rationale: string;
  /** Admitted, but the page stays private until ownership is proven. */
  readonly proofRequired?: boolean;
  /** Why the golden path held this artist (controlled gate only). */
  readonly goldenPathHold?: GoldenPathAdmissionReason;
  /** 0-100 confidence; useful for retroactive analysis of where to tune thresholds. */
  readonly score: number;
  /** Rule-versioned capture disposition, separate from the routing rationale. */
  readonly qualificationDecision?: QualificationDecision;
  /**
   * JOV-7144: Mom-Test coverage from the shared qualification contract. The
   * model asks one past-behavior question about `nextDimension` next.
   */
  readonly qualification?: {
    readonly coveredDimensions: readonly MomTestDimension[];
    readonly missingDimensions: readonly MomTestDimension[];
    readonly nextDimension: MomTestDimension | null;
  };
}

/** Maximum LLM turns before we force a decision even with weak signal. */
export const MAX_INTERVIEW_TURNS_BEFORE_FORCE = 3;

/** Spotify follower bands that auto-qualify for instant access. */
const INSTANT_ACCESS_FOLLOWER_THRESHOLD = 1_000;

/**
 * Score the accumulated signal and return a routing decision.
 *
 * Pure function, deterministic, no I/O. Safe to call repeatedly across turns.
 *
 * Decision rules (top match wins):
 *  1. Stated disqualifier (wrong audience) → waitlist
 *  2. Verified Spotify followers >= 1k → instant_access
 *  3. Hit MAX_INTERVIEW_TURNS_BEFORE_FORCE without verified signal → waitlist
 *  4. Otherwise → needs_more_info, naming the next Mom-Test dimension
 */
export function evaluateAccessSignal(
  input: AccessDecisionInput
): AccessDecision {
  const { signal, turnCount } = input;

  // Always resolve followers through the canonical metrics contract so access
  // decisions cannot mix monthly listeners into the follower threshold.
  const metrics =
    input.metrics ??
    normalizeArtistMetrics(
      { spotifyFollowers: input.spotifyFollowers },
      { source: 'tool_output' }
    );
  const spotifyFollowers = getDisplaySpotifyFollowers(metrics);

  const receipt = qualificationReceipt(toQualificationInput(signal));
  const qualification = {
    coveredDimensions: receipt.coveredDimensions,
    missingDimensions: receipt.missingDimensions,
    nextDimension: receipt.missingDimensions[0] ?? null,
  };

  // 1. A stated disqualifier (wrong audience) is an honest waitlist.
  if (receipt.disqualifiers.length > 0) {
    return {
      kind: 'waitlist',
      rationale: `disqualified_${receipt.disqualifiers.join('_')}`,
      score: 20,
      qualification,
    };
  }

  // 2. Verified Spotify signal (server-derived, JOV-7143) — instant access.
  if (
    spotifyFollowers !== null &&
    spotifyFollowers >= INSTANT_ACCESS_FOLLOWER_THRESHOLD
  ) {
    return {
      kind: 'instant_access',
      rationale: `spotify_followers_${spotifyFollowers}`,
      score: 90,
      qualification,
    };
  }

  // 2b. Verified Spotify catalog artist below 1k followers (including older
  // catalogs in `no_active_release` / `between_releases`): real server-confirmed
  // catalog depth qualifies without requiring self-reported audience size.
  const verifiedCatalogReleases =
    typeof input.catalogReleases === 'number' &&
    Number.isFinite(input.catalogReleases)
      ? Math.max(0, Math.floor(input.catalogReleases))
      : 0;
  if (
    Boolean(input.spotifyArtistId) &&
    verifiedCatalogReleases >= 1 &&
    (verifiedCatalogReleases >= 2 || (spotifyFollowers ?? 0) >= 100)
  ) {
    return {
      kind: 'instant_access',
      rationale: `spotify_catalog_releases_${verifiedCatalogReleases}`,
      score: 80,
      proofRequired: true,
      qualification,
    };
  }

  // 3. Turn cap reached — run the qualification decision on what was captured
  //    (Tim 2026-11-09): never a silent default waitlist. Self-reported
  //    audience size never grants access on its own (JOV-7144): it is
  //    unverified. At the cap the decision can only land queued (our turn
  //    budget, needs stored) or disqualified — never `waitlisted` directly.
  if (turnCount >= MAX_INTERVIEW_TURNS_BEFORE_FORCE) {
    const capDecision = decideQualification({
      receipt,
      answers: toQualificationInput(signal).answers,
      turnCapReached: true,
    });
    return {
      // Keep the established routing rationale; the structured disposition
      // retains the queued reason and captured needs without parsing that text.
      kind: 'waitlist',
      rationale:
        capDecision.outcome === 'disqualified'
          ? capDecision.reason
          : `max_turns_reached_${turnCount}`,
      score: capDecision.outcome === 'disqualified' ? 20 : 30,
      qualificationDecision: capDecision,
      qualification,
    };
  }

  // 4. Not enough signal yet — ask about the next uncovered Mom-Test dimension.
  return {
    kind: 'needs_more_info',
    rationale: 'insufficient_signal',
    score: 10,
    qualification,
  };
}

export interface OnboardingAccessInput {
  /** Undefined is legacy state; null is an explicitly unresolved role. */
  readonly activeRole?: string | null;
  readonly accessControlled: boolean;
  readonly spotifyArtistId: string | null;
  /** Any public profile link (propose_social_link); qualifies non-artists. */
  readonly publicProfileUrl?: string | null;
  readonly spotifyFollowers: number | null;
  /** Server-derived Spotify release count from catalog preview, if available. */
  readonly catalogReleases?: number | null;
  readonly metrics?: CanonicalArtistMetrics | null;
  /**
   * Golden-path verdict resolved once per turn by the handler (already null
   * when auto-accept capacity is full or the verdict is unreadable). Only the
   * controlled-access branch reads it.
   */
  readonly goldenPathVerdict?: GoldenPathVerdict | null;
  /** Capacity/throttle hold from the turn context; wins over an admit. */
  readonly goldenPathHold?: GoldenPathAdmissionReason | null;
  readonly signals: readonly Omit<
    InterviewSignalsMetadata['signals'][number],
    'recordedAt'
  >[];
  readonly turnCount: number;
  /** A band parsed from the current turn that has not been recorded yet. */
  readonly extraBand?: AudienceBand | null;
}

/**
 * JOV-7144: the single onboarding access gate, shared by the LLM tool
 * (`proposeNextStep`) and the scripted fallback engine so they cannot drift.
 * The DB-backed controlled-access gate stays authoritative.
 */
export function decideOnboardingAccess(
  input: OnboardingAccessInput
): AccessDecision {
  if (input.activeRole === null)
    return {
      kind: 'needs_more_info',
      rationale: 'role_priority_required',
      score: 0,
    };
  const musicJob =
    input.activeRole === undefined || input.activeRole === 'artist';
  if (input.accessControlled) {
    // Tim 2026-10-25: admit when the golden path is green. A server-resolved,
    // non-high-profile artist is admitted instead of waitlisted; the claim
    // path reserves the capacity slot and records the same reason.
    const admission = decideGoldenPathAdmission({
      spotifyArtistId: musicJob ? input.spotifyArtistId : null,
      reach: getDisplaySpotifyFollowers(
        input.metrics ??
          normalizeArtistMetrics(
            { spotifyFollowers: input.spotifyFollowers },
            { source: 'tool_output' }
          )
      ),
      goldenPathVerdict: input.goldenPathVerdict ?? null,
    });
    const goldenPathHold =
      input.goldenPathHold ?? (admission.admit ? null : admission.reason);
    if (!goldenPathHold) {
      return {
        kind: 'instant_access',
        rationale: `golden_path_${admission.reason}`,
        score: 80,
        proofRequired: true,
      };
    }
    // Artists are admitted first; everyone else reserves their name (Tim
    // 2026-09-29, JOV-3379). Either a confirmed Spotify artist or any public
    // profile link is enough evidence to save the reservation.
    if (!(musicJob && input.spotifyArtistId) && !input.publicProfileUrl) {
      return {
        kind: 'needs_more_info',
        rationale: 'public_profile_required_for_waitlist',
        score: 0,
      };
    }
    return {
      kind: 'waitlist',
      rationale: 'controlled_access_gate_enabled',
      score: 100,
      goldenPathHold,
    };
  }
  if (!musicJob) {
    return { kind: 'waitlist', rationale: 'role_request_access', score: 100 };
  }
  const recordedAt = new Date().toISOString();
  const signals = input.signals.map(signal => ({ ...signal, recordedAt }));
  if (input.extraBand) {
    signals.push({ audienceBand: input.extraBand, recordedAt });
  }
  return evaluateAccessSignal({
    signal: collapseInterviewSignals(signals),
    spotifyArtistId: musicJob ? input.spotifyArtistId : null,
    spotifyFollowers: musicJob ? input.spotifyFollowers : null,
    catalogReleases: musicJob ? (input.catalogReleases ?? null) : null,
    metrics: musicJob ? input.metrics : null,
    turnCount: input.turnCount,
  });
}

export function decideOnboardingTurnAccess(
  state: OnboardingTurnState
): AccessDecision {
  return decideOnboardingAccess({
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
}

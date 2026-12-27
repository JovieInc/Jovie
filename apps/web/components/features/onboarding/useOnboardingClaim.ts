'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { useAuthSafe } from '@/hooks/useClerkSafe';
import { track } from '@/lib/analytics';
import {
  markSignupFirstValuePending,
  trackFunnelStep,
} from '@/lib/analytics/signup-funnel-client';
import { buildAuthOfferContinueUrl } from '@/lib/auth/auth-shell-offer';
import { getPlanIntentRecord, isPaidIntent } from '@/lib/auth/plan-intent';
import { ONBOARDING_FUNNEL_EVENTS } from '@/lib/onboarding/funnel-events';
import {
  clearPostKeepEnrichmentNotes,
  readPostKeepEnrichmentNotes,
} from '@/lib/onboarding/post-keep-enrichment-notes';
import { HELD_SETUP_RESUME } from '@/lib/onboarding/return-to';

import {
  ONBOARDING_REQUEST_MS,
  onboardingRequest,
} from './onboardingChatTransport.request';

/**
 * Auto-claim the anonymous onboarding conversation when the visitor
 * authenticates mid-flow (JOV-2132 PR 4).
 *
 * Fires on mount and after completed chat turns while Better Auth reports the user
 * is signed in. Calls POST /api/onboarding/claim — the server reads the signed
 * `jovie_onboarding_session` cookie and attaches matching anonymous
 * conversations to the freshly created user.
 *
 * On a durable pending receipt it navigates to `/waitlist`; a server-verified
 * completed interview (`readyForCheckout`) continues to
 * `/onboarding/checkout`. Claimed transcript ownership alone is NOT a
 * handoff signal (JOV-8068): `claimed > 0` / `alreadyClaimed` without a
 * terminal next-step decision keeps the user on /start and retries after the
 * next turn. Missing durable artist data stays in the same `/start`
 * conversation and retries after the next natural-language turn. If the
 * claim returns `claimed: 0` without an idempotent receipt, it stays put and
 * retries after later chat activity.
 *
 * Duplicate-request guard (JOV-2203):
 * React 18+ re-runs effects whenever any dependency changes. Clerk's auth
 * state updates (`isLoaded`, `isSignedIn`) can fire the effect multiple
 * times before the first fetch resolves, causing duplicate POST calls.
 * `inflightTriggersRef` prevents a second fetch starting for the same
 * `claimTrigger` value while one is already in-flight.
 */

export type ClaimStatus =
  | 'idle'
  | 'pending'
  | 'claimed'
  | 'no-op'
  /** Missing durable public artist identity — stay on /start; name identity next action. */
  | 'intake-required'
  | 'retry-after-webhook'
  | 'identity-conflict'
  | 'error';

interface ClaimResponse {
  readonly heldAction?: 'resume' | 'support';
  readonly claimed?: number;
  readonly conversationId?: string;
  readonly retryAfterWebhook?: boolean;
  /** Signup checks gave no answer yet; nothing was recorded. */
  readonly admissionPending?: boolean;
  readonly alreadyClaimed?: boolean;
  readonly errorCode?: string;
  readonly profileError?: { readonly errorCode: string };
  readonly waitlistIntakeRequired?: boolean;
  readonly waitlist?: {
    readonly entryId: string;
    readonly status: string;
    readonly outcome: string;
  };
  readonly profile?: {
    readonly profileId: string | null;
    readonly handle: string | null;
    readonly status: 'created' | 'updated' | 'skipped';
  } | null;
  /**
   * Server-verified terminal handoff: a completed interview produced a
   * materialized public profile. Only this (or a durable waitlist entry)
   * may navigate off /start — bare `claimed`/`alreadyClaimed` may not.
   */
  readonly readyForCheckout?: boolean;
}

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1_500;
/** Bound hung claim fetches so Keep card can settle to error recovery (ONB-42). */
export const CLAIM_TIMEOUT_MS = ONBOARDING_REQUEST_MS;

/**
 * Wait until the next paint(s) so Keep handoff can commit idle preparing
 * before claim flips to `pending` (ONB-50 / JOV-14952).
 *
 * Double-rAF is the smallest reversible signal that the browser has had a
 * chance to paint the idle Keep card; setting `pending` in the same turn as
 * sign-in made handoff born-pending (ONB-49).
 */
export function waitForClaimHandoffPaint(): Promise<void> {
  return new Promise(resolve => {
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf !== 'function') {
      queueMicrotask(resolve);
      return;
    }
    raf.call(globalThis, () => {
      raf.call(globalThis, () => resolve());
    });
  });
}

export function useOnboardingClaim(
  claimTrigger = 0,
  enabled = true,
  onHeldSupport?: () => void
): ClaimStatus {
  const { isLoaded, isSignedIn } = useAuthSafe();
  const router = useRouter();
  const [status, setStatus] = useState<ClaimStatus>('idle');
  const completedTriggersRef = useRef<Set<number>>(new Set());
  const inflightTriggersRef = useRef<Set<number>>(new Set());
  const claimedRef = useRef(false);

  useEffect(() => {
    if (!enabled || !isLoaded || !isSignedIn) return;
    if (claimedRef.current) return;
    const completedTriggers = completedTriggersRef.current;
    const inflightTriggers = inflightTriggersRef.current;
    if (completedTriggers.has(claimTrigger)) return;
    // Prevent duplicate in-flight requests for the same trigger value.
    // This guards against React re-running the effect before the fetch
    // resolves (e.g. Clerk auth state updates: isLoaded false→true, then
    // isSignedIn false→true on the same claimTrigger value).
    if (inflightTriggers.has(claimTrigger)) return;
    inflightTriggers.add(claimTrigger);

    let cancelled = false;
    const controller = new AbortController();
    let retryTimerId: ReturnType<typeof setTimeout> | null = null;
    const markTriggerCompleted = () => {
      completedTriggers.add(claimTrigger);
      inflightTriggers.delete(claimTrigger);
    };

    const attemptClaim = async (attempt: number): Promise<void> => {
      // ONB-50: first attempt stays `idle` until Keep handoff can paint
      // preparing. Retries already left idle (retry-after-webhook / later
      // trigger) and must not re-open an idle window.
      if (attempt === 1) {
        await waitForClaimHandoffPaint();
        if (cancelled) return;
      }
      // Keep an unresolved ownership conflict visible while a later turn is
      // checked; an in-flight retry is not evidence the conflict cleared.
      setStatus(current =>
        current === 'identity-conflict' ? current : 'pending'
      );
      const startedAt = Date.now();
      let response: Response;
      try {
        const enrichment = readPostKeepEnrichmentNotes();
        response = await onboardingRequest('/api/onboarding/claim', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(enrichment ? { enrichment } : {}),
          // ONB-42: hung claim must not leave forever-receipt / Linking with
          // no recovery. Abort settles to existing error Keep-card copy.
          signal: controller.signal,
        });
      } catch {
        if (!cancelled) {
          markTriggerCompleted();
          setStatus('error');
        }
        return;
      }
      if (cancelled) return;

      let body: ClaimResponse;
      try {
        body = (await response.json()) as ClaimResponse;
      } catch {
        if (!cancelled) {
          markTriggerCompleted();
          setStatus('error');
        }
        return;
      }
      if (cancelled) return;

      if (response.status === 401 || response.status === 403) {
        // Unauthenticated or non-owner — ownership gate fails closed; no
        // reserved / locked-in / manage-as-owner success navigation.
        markTriggerCompleted();
        setStatus('error');
        return;
      }

      if (
        body.errorCode === 'SPOTIFY_IDENTITY_CONFLICT' ||
        body.profileError?.errorCode === 'SPOTIFY_IDENTITY_CONFLICT'
      ) {
        // Preserve the transcript for correction; a saved waitlist receipt is
        // not proof that its requested profile/handle was reserved.
        markTriggerCompleted();
        setStatus('identity-conflict');
        return;
      }

      if (!response.ok) {
        markTriggerCompleted();
        setStatus('error');
        trackFunnelStep({
          funnel: 'artist_signup',
          step: 'claim_complete',
          outcome: 'error',
          surface: 'onboarding',
          reason:
            body.errorCode === 'WAITLIST_SAVE_FAILED'
              ? 'waitlist_save_failed'
              : `http_${response.status}`,
        });
        if (body.errorCode === 'WAITLIST_SAVE_FAILED') {
          track(ONBOARDING_FUNNEL_EVENTS.WAITLIST_SAVE_FAILED, {
            surface: 'start_chat',
            duration_ms: Date.now() - startedAt,
            http_status: response.status,
            attempt,
          });
        }
        return;
      }

      if (
        (body.retryAfterWebhook || body.admissionPending) &&
        attempt < MAX_RETRIES
      ) {
        setStatus('retry-after-webhook');
        retryTimerId = setTimeout(() => {
          retryTimerId = null;
          if (!cancelled) void attemptClaim(attempt + 1);
        }, RETRY_DELAY_MS);
        return;
      }

      // Only the receipt navigates back to setup. Setup itself also calls
      // this hook on mount and must stay put while the artist answers.
      if (onHeldSupport && body.heldAction) {
        markTriggerCompleted();
        if (body.heldAction === 'resume') {
          router.replace(`${APP_ROUTES.START}?resume=${HELD_SETUP_RESUME}`);
        } else {
          onHeldSupport();
        }
        return;
      }

      const completeClaim = () => {
        markTriggerCompleted();
        claimedRef.current = true;
        setStatus('claimed');
        track(ONBOARDING_FUNNEL_EVENTS.AUTH_COMPLETED, {
          surface: 'start_chat',
        });
        if (body.waitlist?.entryId) {
          trackFunnelStep({
            funnel: 'artist_signup',
            step: 'claim_complete',
            outcome: 'dropped',
            surface: 'onboarding',
            reason: 'waitlisted',
          });
          track(ONBOARDING_FUNNEL_EVENTS.WAITLISTED, {
            surface: 'start_chat',
            entry_id: body.waitlist.entryId,
            status: body.waitlist.status,
            outcome: body.waitlist.outcome,
            duration_ms: Date.now() - startedAt,
          });
          clearPostKeepEnrichmentNotes();
          router.replace(APP_ROUTES.WAITLIST);
          return;
        }
        if (body.profile?.profileId) {
          markSignupFirstValuePending();
          track(ONBOARDING_FUNNEL_EVENTS.PROFILE_CREATED, {
            profile_id: body.profile.profileId,
            handle: body.profile.handle ?? undefined,
            method: 'chat_claim',
            status: body.profile.status,
          });
        }
        // A completed interview still needs the checkout step after a free
        // email fallback. Only paid selections use the explicit offer URL.
        const offer = getPlanIntentRecord();
        router.replace(
          offer && isPaidIntent(offer.plan)
            ? buildAuthOfferContinueUrl(offer)
            : APP_ROUTES.ONBOARDING_CHECKOUT
        );
      };

      if (body.waitlistIntakeRequired) {
        // Missing durable artist/social identity. Stay in this /start
        // conversation and retry after the next natural-language turn.
        // ONB-40: distinct from generic `no-op` so the Keep card can name
        // artist/Spotify recovery instead of a vague "Reply below…".
        track(ONBOARDING_FUNNEL_EVENTS.WAITLIST_INTAKE_REQUIRED, {
          surface: 'start_chat',
          duration_ms: Date.now() - startedAt,
        });
        markTriggerCompleted();
        setStatus('intake-required');
        return;
      }

      if ((body.claimed && body.claimed > 0) || body.alreadyClaimed) {
        // JOV-8068: transcript ownership is claimed, but that is not proof
        // the interview finished. Only a durable waitlist receipt or a
        // server-verified readyForCheckout may navigate off /start; anything
        // less stays in the conversation and retries after the next turn.
        // ONB-38: label that stall `no-op` so the Keep card stops promising a
        // receipt/link while nothing is in flight.
        if (body.waitlist?.entryId || body.readyForCheckout) {
          completeClaim();
          return;
        }
        markTriggerCompleted();
        setStatus('no-op');
        return;
      }

      // claimed:0 → no anonymous transcript for this session. User signed
      // up but no conversation to claim. Continue on /start.
      markTriggerCompleted();
      setStatus('no-op');
    };

    void attemptClaim(1);

    return () => {
      cancelled = true;
      controller.abort();
      if (retryTimerId !== null) {
        clearTimeout(retryTimerId);
        retryTimerId = null;
      }
      if (!completedTriggers.has(claimTrigger)) {
        inflightTriggers.delete(claimTrigger);
      }
    };
    // `router` is intentionally excluded from deps. useRouter() returns a
    // stable singleton in Next.js App Router — including it would cause
    // spurious effect re-runs only in test environments where the mock
    // returns a new object reference on every call. The `inflightTriggersRef`
    // guard already prevents duplicate requests if the effect does re-run.
    // The router closure value is always current for the navigate-on-claim
    // path because navigation only happens after a successful fetch response,
    // long after any router reference churn would have settled.
  }, [claimTrigger, enabled, isLoaded, isSignedIn, onHeldSupport]); // eslint-disable-line react-hooks/exhaustive-deps

  return status;
}

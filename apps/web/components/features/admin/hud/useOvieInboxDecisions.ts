'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { isDesktopEnvironment } from '@/lib/desktop/electron-bridge';
import type { OvieInbox as Inbox, OvieInboxCase } from '@/lib/ovie/inbox';
import {
  forgetUnsavedDecision,
  inboxDecisionOutcome,
  keepUnsavedDecision,
  unsavedDecisionFor,
} from '@/lib/ovie/inbox-decision-outcome';
import { inboxDecisionRequest } from '@/lib/ovie/inbox-decision-request';
import { postInboxDecision } from '@/lib/ovie/post-inbox-decision';
import { FREQUENT_CACHE } from '@/lib/queries/cache-strategies';
import type { PasskeyStepUpError } from '@/lib/workspace-lock/unlock-with-passkey';

export const OVIE_INBOX_QUERY_KEY = ['ovie', 'inbox'] as const;
export const OVIE_OPERATOR_INBOX_QUERY_KEY = [
  ...OVIE_INBOX_QUERY_KEY,
  'operator',
] as const;

class OvieInboxAccessDenied extends Error {}

export function isOvieInboxAccessDenied(error: Error | null): boolean {
  return error instanceof OvieInboxAccessDenied;
}

/** Read-only observers share one operator snapshot without acquiring a decision handler. */
export function useOvieInboxSnapshot(includeOperatorAsks: boolean) {
  return useQuery<Inbox>({
    queryKey: includeOperatorAsks
      ? OVIE_OPERATOR_INBOX_QUERY_KEY
      : OVIE_INBOX_QUERY_KEY,
    queryFn: async ({ signal }) => {
      const [response, operatorAsks] = await Promise.all([
        fetch('/api/ovie/inbox', { signal, cache: 'no-store' }),
        includeOperatorAsks
          ? import('@/lib/ovie/read-operator-asks').then(module =>
              module.readOperatorAsks(signal)
            )
          : undefined,
      ]);
      if (response.status === 401 || response.status === 403) {
        throw new OvieInboxAccessDenied(
          'Sign in with an Operator account to see this inbox.'
        );
      }
      if (!response.ok)
        throw new Error(
          'Inbox could not load. Retry to check pending decisions.'
        );
      const summer: Inbox = await response.json();
      return operatorAsks
        ? {
            cases: [...operatorAsks.cases, ...summer.cases],
            issues: [...summer.issues, ...operatorAsks.issues],
          }
        : summer;
    },
    ...FREQUENT_CACHE,
    refetchOnWindowFocus: includeOperatorAsks ? 'always' : true,
    refetchOnMount: true,
  });
}

export interface OvieInboxReceipt {
  readonly item: OvieInboxCase;
  readonly decision: 'approve' | 'reject';
  /** False until the server says it has the answer. */
  readonly saved: boolean;
}

export interface OvieInboxFailure {
  readonly item: OvieInboxCase;
  readonly decision: 'approve' | 'reject';
  readonly message: string;
  /** What was sent, so Retry repeats the same answer. */
  readonly notes: string;
  /**
   * The Mac app cannot use passkeys kept in 1Password or iCloud Keychain, so a
   * failed passkey check there also offers the browser, where they work.
   */
  readonly offerBrowser: boolean;
}

/** By name, so the passkey module stays out of the inbox bundle. */
function isPasskeyStepUpError(error: unknown): error is PasskeyStepUpError {
  return error instanceof Error && error.name === 'PasskeyStepUpError';
}

/**
 * The Inbox the decision route returns with a recorded decision: the approval
 * queue after its refill (JOV-16598). Null when the response carries none.
 */
async function returnedInbox(response: Response): Promise<Inbox | null> {
  try {
    const body: unknown = await response.json();
    const inbox =
      body && typeof body === 'object' && 'inbox' in body
        ? (body as { inbox: unknown }).inbox
        : null;
    return inbox &&
      typeof inbox === 'object' &&
      Array.isArray((inbox as Inbox).cases) &&
      Array.isArray((inbox as Inbox).issues)
      ? (inbox as Inbox)
      : null;
  } catch {
    return null;
  }
}

/**
 * One implementation of the Ovie inbox read and decide path, shared by the
 * Inbox panel and the composer dock. The operator queue has its own cache
 * because it also includes Linear and design requests. Swipe-binary cards advance
 * optimistically (`decideNow`): the
 * next card shows at once, the last decision stays as a receipt, and a failed
 * write restores the card with Retry. An answer reads as saved only once the
 * server says so, and one it never confirmed is offered again after a refresh
 * (JOV-18373). A 409 counts as recorded elsewhere only when it says that.
 *
 * Both views refresh on decisions, focus and explicit Refresh. The operator
 * queue rechecks stale snapshots on mount and sources on focus (JOV-16598).
 */
export function useOvieInboxDecisions({
  includeOperatorAsks = false,
}: {
  readonly includeOperatorAsks?: boolean;
} = {}) {
  const queryClient = useQueryClient();
  const queryKey = includeOperatorAsks
    ? OVIE_OPERATOR_INBOX_QUERY_KEY
    : OVIE_INBOX_QUERY_KEY;
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [receipt, setReceipt] = useState<OvieInboxReceipt | null>(null);
  const [failure, setFailure] = useState<OvieInboxFailure | null>(null);
  const query = useOvieInboxSnapshot(includeOperatorAsks);

  /**
   * After a recorded decision: take the queue the server returned, or read
   * it again. A Summer receipt replaces only the Summer slice of the combined
   * snapshot; a decision in another source needs a complete read.
   */
  async function refreshFrom(response: Response, item: OvieInboxCase) {
    const inbox = await returnedInbox(response);
    if (!inbox || (includeOperatorAsks && item.source.system !== 'summer')) {
      await query.refetch();
      return;
    }
    if (!includeOperatorAsks) {
      queryClient.setQueryData<Inbox>(queryKey, inbox);
      return;
    }
    queryClient.setQueryData<Inbox>(queryKey, current =>
      current
        ? {
            cases: [
              ...current.cases.filter(
                entry => entry.source.system !== 'summer'
              ),
              ...inbox.cases,
            ],
            issues: [...new Set([...current.issues, ...inbox.issues])],
          }
        : undefined
    );
  }

  /** Form decision (notes, modify): waits for the server, then refetches. */
  async function decide(
    item: OvieInboxCase,
    decision: 'approve' | 'reject' | 'modify',
    notes: string
  ): Promise<boolean> {
    if (!item.decisionTarget || submittingRef.current) return false;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const request = inboxDecisionRequest(
        item.decisionTarget,
        decision,
        notes,
        crypto.randomUUID()
      );
      const response = await postInboxDecision(request);
      if (!response.ok) {
        const outcome = await inboxDecisionOutcome(response);
        if (response.status === 409) await query.refetch();
        throw new Error(
          outcome.kind === 'already-decided'
            ? 'This decision was already recorded. The inbox is current.'
            : response.status === 409
              ? 'Not saved. This decision changed. Review the latest evidence and retry.'
              : 'Not saved. Your notes are kept; retry.'
        );
      }
      queryClient.setQueryData<Inbox>(queryKey, current =>
        current
          ? {
              ...current,
              cases: current.cases.filter(entry => entry.id !== item.id),
            }
          : current
      );
      await refreshFrom(response, item);
      return true;
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Decision could not be recorded.'
      );
      return false;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function removeCase(id: string) {
    queryClient.setQueryData<Inbox>(queryKey, current =>
      current
        ? { ...current, cases: current.cases.filter(entry => entry.id !== id) }
        : current
    );
  }

  function restoreCase(target: OvieInboxCase) {
    queryClient.setQueryData<Inbox>(queryKey, current =>
      current && !current.cases.some(entry => entry.id === target.id)
        ? { ...current, cases: [target, ...current.cases] }
        : current
    );
  }

  /** Optimistic: the next card shows at once; a failure restores this one. */
  async function decideNow(
    target: OvieInboxCase,
    decision: 'approve' | 'reject',
    notes = ''
  ) {
    if (!target.decisionTarget || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    setFailure(null);
    setReceipt({ item: target, decision, saved: false });
    keepUnsavedDecision(target.id, { decision, notes });
    removeCase(target.id);
    let recorded: Response | null = null;
    let refusal = 'Not saved. Retry.';
    try {
      const request = inboxDecisionRequest(
        target.decisionTarget,
        decision,
        notes,
        crypto.randomUUID()
      );
      const response = await postInboxDecision(request);
      const outcome = await inboxDecisionOutcome(response);
      if (outcome.kind === 'not-saved') {
        refusal = outcome.message;
        throw new Error(outcome.message);
      }
      forgetUnsavedDecision(target.id);
      if (outcome.kind === 'already-decided') {
        // The refreshed inbox is the truth.
        setReceipt(null);
        setError('This decision was already recorded. The inbox is current.');
        return;
      }
      setReceipt({ item: target, decision, saved: true });
      recorded = response;
    } catch (caught) {
      const passkey = isPasskeyStepUpError(caught);
      setReceipt(null);
      restoreCase(target);
      setFailure({
        item: target,
        decision,
        notes,
        message: passkey ? `Not saved. ${caught.message}` : refusal,
        offerBrowser: passkey && isDesktopEnvironment(),
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      void (recorded ? refreshFrom(recorded, target) : query.refetch());
    }
  }

  // Refreshed or closed before the server confirmed: the case is still here,
  // so the answer never landed. Offer the same one again.
  const cases = query.data?.cases;
  useEffect(() => {
    if (!cases || submittingRef.current) return;
    setFailure(current => {
      if (current) return current;
      for (const item of cases) {
        const unsaved = item.decisionTarget && unsavedDecisionFor(item.id);
        if (unsaved)
          return {
            item,
            ...unsaved,
            message: `Your ${unsaved.decision === 'approve' ? 'approval' : 'rejection'} was not saved. Retry.`,
            offerBrowser: false,
          };
      }
      return current;
    });
  }, [cases]);

  return {
    query,
    submitting,
    error,
    receipt,
    failure,
    decide,
    decideNow,
  };
}

/**
 * Summer cards, design proposals and visual changes are binary: Approve or
 * Reject, with Discuss for anything else. Linear asks (typed answers) and
 * certifications (evidence notes) keep their own forms.
 */
export function isSwipeDecision(item: OvieInboxCase): boolean {
  const kind = item.decisionTarget?.kind;
  return (
    !item.certification &&
    (kind === 'summer' || kind === 'design' || kind === 'visual')
  );
}

/**
 * What an artist can do with a release draft item, kept free of zod so the
 * web inbox card can import it without adding a schema library to the first
 * download (JOV-17922).
 */

/** Accept content an SMS draft requires: the artist confirmed the send. */
export const RELEASE_DRAFT_SEND_CONFIRMATION = 'send' as const;

export const RELEASE_DRAFT_HOLD_CODES = [
  'link-broken',
  'link-unchecked',
  'timing-out-of-date',
  'release-missing',
  'drafted-before-checks',
  'send-unconfirmed',
] as const;
export type ReleaseDraftHoldCode = (typeof RELEASE_DRAFT_HOLD_CODES)[number];

export type ReleaseDraftStep = 'approve' | 'retry' | 'edit' | 'reject';

/**
 * What the artist can do next, most useful first. A link problem may clear
 * on its own, so trying again leads; a timing or catalog problem means the
 * words are wrong, so rejecting leads. A draft written before these checks
 * existed can only be rejected. A send whose result is unknown is never
 * offered again, and it is already approved, so nothing is left to do.
 */
export function releaseDraftSteps(
  hold: { readonly code: ReleaseDraftHoldCode } | null
): readonly ReleaseDraftStep[] {
  if (!hold) return ['approve', 'edit', 'reject'];
  switch (hold.code) {
    case 'link-broken':
    case 'link-unchecked':
      return ['retry', 'edit', 'reject'];
    case 'timing-out-of-date':
    case 'release-missing':
      return ['reject', 'edit', 'retry'];
    case 'drafted-before-checks':
      return ['reject'];
    case 'send-unconfirmed':
      return [];
  }
}

/** Where a fan text stands once the artist approved it. */
export type ReleaseDraftSendState =
  | { readonly kind: 'unsent' }
  | { readonly kind: 'unconfirmed' }
  | { readonly kind: 'sent'; readonly sent: number }
  | {
      readonly kind: 'stopped';
      readonly sent: number;
      readonly attempted: number;
    }
  | { readonly kind: 'rejected' };

/**
 * Reads the send from the draft itself. An approved draft has a send that
 * started with no recorded result: some texts may be out, and it is never
 * offered for approval again.
 */
export function releaseDraftSendState(draft: {
  readonly status: string;
  readonly delivery?: {
    readonly acceptedRecipients: number;
    readonly attemptedRecipients: number;
  };
}): ReleaseDraftSendState {
  const sent = draft.delivery?.acceptedRecipients ?? 0;
  switch (draft.status) {
    case 'pending':
      return { kind: 'unsent' };
    case 'approved':
      return { kind: 'unconfirmed' };
    case 'dispatched':
      return { kind: 'sent', sent };
    case 'rejected':
      return { kind: 'rejected' };
    default:
      return {
        kind: 'stopped',
        sent,
        attempted: draft.delivery?.attemptedRecipients ?? sent,
      };
  }
}

function fans(count: number): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'fan' : 'fans'}`;
}

export function releaseDraftSendStatusText(
  state: Exclude<ReleaseDraftSendState, { kind: 'unsent' }>
): string {
  switch (state.kind) {
    case 'unconfirmed':
      return 'Sending started. Some texts may have gone out, so it will not be sent again.';
    case 'sent':
      return `Sent to ${fans(state.sent)}.`;
    case 'stopped':
      return `Sending stopped after ${fans(state.sent)} of ${state.attempted.toLocaleString('en-US')}. It will not be sent again from here.`;
    case 'rejected':
      return 'This draft was rejected, so nothing was sent.';
  }
}

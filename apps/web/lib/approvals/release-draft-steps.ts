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
] as const;
export type ReleaseDraftHoldCode = (typeof RELEASE_DRAFT_HOLD_CODES)[number];

export type ReleaseDraftStep = 'approve' | 'retry' | 'edit' | 'reject';

/**
 * What the artist can do next, most useful first. A link problem may clear
 * on its own, so trying again leads; a timing or catalog problem means the
 * words are wrong, so rejecting leads. A draft written before these checks
 * existed can only be rejected.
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
  }
}

/**
 * The shell starts with pending reviews and adds artist tasks from the existing cache.
 * `unknown` deliberately fails open: a transient data failure must never hide
 * a destination a creator may still need.
 *
 * Total-versus-page contract: `pendingCount` is the uncapped source-eligible
 * pending-row total (see `countPendingCreatorInboxActions`), not the number
 * of cards the Inbox page renders — the feed caps its candidate page, so the
 * badge can exceed the rendered card count. The count is source-eligible,
 * not renderable-verified: payload-level validity is enforced at map time,
 * and malformed-payload exclusion from this count remains outstanding work.
 */
export interface InboxNavigationAvailability {
  readonly state: 'available' | 'empty' | 'unknown';
  readonly pendingCount: number | null;
  /** Confirmed items while another source is still unmeasured. */
  readonly minimumPendingCount?: number;
}

export const UNKNOWN_INBOX_NAVIGATION_AVAILABILITY: InboxNavigationAvailability =
  {
    state: 'unknown',
    pendingCount: null,
  };

/**
 * Status literal the Inbox pending-count query filters `suggested_actions` by.
 * Must stay a member of the `suggested_action_status` pg enum — an out-of-enum
 * literal breaks every Inbox load in prod (JOV-3125/JOV-5160 class). Covered
 * by a unit test against `suggestedActionStatusEnum.enumValues`.
 */
export const PENDING_SUGGESTED_ACTION_STATUS = 'pending' as const;

export function resolveInboxNavigationAvailability(
  pendingSuggestedActionCount: number,
  pendingTourDateCount: number
): InboxNavigationAvailability {
  return resolveWaitingAvailability(
    pendingSuggestedActionCount + pendingTourDateCount,
    0
  );
}

export function resolveWaitingAvailability(
  reviewCount: number,
  waitingTaskCount: number
): InboxNavigationAvailability {
  const pendingCount = reviewCount + waitingTaskCount;

  return pendingCount > 0
    ? { state: 'available', pendingCount }
    : { state: 'empty', pendingCount: 0 };
}

export function shouldShowInboxNavigation(
  availability: InboxNavigationAvailability | undefined
): boolean {
  return availability?.state !== 'empty';
}

/** Count-aware pending-work label — a lone item stays singular. */
export function formatInboxPendingWorkLabel(
  pendingCount: number | { minimum: number }
): string {
  const exact = typeof pendingCount === 'number';
  const count = exact ? pendingCount : pendingCount.minimum;
  const phrase = count === 1 ? 'Item Needs Attention' : 'Items Need Attention';
  return `${exact ? '' : 'At least '}${count} ${phrase}`;
}

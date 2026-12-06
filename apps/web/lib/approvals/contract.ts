/**
 * One approval inbox (`jovie.approval/v1`).
 *
 * Every Jovie and Ovie approval or verification that waits on a person is one
 * `ApprovalItem` in one durable queue (JOV-16598). The web Ovie inbox, the
 * iOS Ov and Jovie inboxes, and actionable APNs notifications are all
 * consumers of the same items; sources (Summer cards, Linear asks, visual QA,
 * design proposals, certifications, "Would you buy?", taste, a creator's own
 * profile approvals) are producers.
 *
 * Invariants every producer and consumer keeps:
 * 1. Dedupe: one open item per `dedupeKey`. Re-producing the same source ref
 *    and revision is a no-op; a new revision supersedes the old item.
 * 2. Risk is derived on the server from the source and its payload. A value
 *    sent by a client is never trusted.
 * 3. Approving anything that spends, sends outbound, touches secrets or prod
 *    data, or can't be undone requires the recipient's own unlocked device
 *    (`authenticationRequired` notification action) or session. Rejecting
 *    never does: saying no is always safe.
 * 4. A decision is idempotent on (item id, decision). A second identical
 *    decision returns the recorded one; a conflicting one is refused.
 * 5. Nothing fails silently: every decision ends in a recorded state or a
 *    visible failure the device shows with a retry.
 *
 * Pure module: shared by server, web client and the Swift mirror's tests.
 */

export const APPROVAL_CONTRACT = 'jovie.approval/v1' as const;

/** Where an item came from. Adding a source means adding a producer. */
export const APPROVAL_SOURCES = [
  'summer',
  'linear',
  'visual',
  'design',
  'certification',
  'would-you-buy',
  'taste',
  'ovie-bounded',
  'profile-approval',
  'connector-action',
  'release-draft',
] as const;
export type ApprovalSource = (typeof APPROVAL_SOURCES)[number];

/** What saying yes would do. Anything but `low` is guarded. */
export const APPROVAL_RISKS = [
  'low',
  'spend',
  'outbound',
  'secrets',
  'prod_data',
  'irreversible',
] as const;
export type ApprovalRisk = (typeof APPROVAL_RISKS)[number];

/** `ov` items go to founders/admins only; `customer` items to the creator. */
export type ApprovalWorkspace = 'ov' | 'customer';

export type ApprovalState = 'open' | 'decided' | 'superseded' | 'expired';

export type ApprovalDecision = 'approve' | 'reject';

/** Where a decision was made, for the ledger and the evals. */
export type ApprovalDecidedVia =
  | 'push' // notification action, lock or home screen
  | 'app' // iOS inbox
  | 'web' // Ovie / Jovie web inbox
  | 'default'; // decision-default deadline passed

export interface ApprovalDecisionDefault {
  readonly decision: ApprovalDecision;
  readonly summary: string;
  readonly deadline: string;
}

export interface ApprovalItem {
  readonly contract: typeof APPROVAL_CONTRACT;
  readonly id: string;
  readonly recipientUserId: string;
  readonly workspace: ApprovalWorkspace;
  readonly source: ApprovalSource;
  /** Id in the source system (Summer card id, Linear issue id, ...). */
  readonly sourceRef: string;
  /** Material revision the ask covers (head SHA, evidence digest, ...). */
  readonly revision: string;
  readonly dedupeKey: string;
  /** The question, one line, action first ("Ship the new pricing card?"). */
  readonly title: string;
  /** What the asker recommends, one line. */
  readonly recommendation: string;
  /** The 1-3 facts the decision turns on. */
  readonly facts: readonly string[];
  readonly risk: ApprovalRisk;
  /** HTTPS image the notification and card lead with; null when none. */
  readonly screenshotUrl: string | null;
  /** In-app path that opens this item (`/app/ov/inbox/<id>`). */
  readonly deepLink: string;
  readonly decisionDefault: ApprovalDecisionDefault | null;
  readonly state: ApprovalState;
  readonly createdAt: string;
  readonly decidedAt: string | null;
  readonly decision: ApprovalDecision | null;
  readonly decidedVia: ApprovalDecidedVia | null;
}

/** APNs category and action ids. The iOS app registers exactly these. */
export const APPROVAL_NOTIFICATION = {
  category: 'JOVIE_APPROVAL',
  guardedCategory: 'JOVIE_APPROVAL_GUARDED',
  approveAction: 'JOVIE_APPROVE',
  rejectAction: 'JOVIE_REJECT',
  resolvedType: 'approval.resolved',
} as const;

export function isGuardedRisk(risk: ApprovalRisk): boolean {
  return risk !== 'low';
}

/** Approving needs an unlocked device; rejecting never does. */
export function requiresDeviceAuthentication(
  risk: ApprovalRisk,
  decision: ApprovalDecision
): boolean {
  return decision === 'approve' && isGuardedRisk(risk);
}

export function approvalNotificationCategory(risk: ApprovalRisk): string {
  return isGuardedRisk(risk)
    ? APPROVAL_NOTIFICATION.guardedCategory
    : APPROVAL_NOTIFICATION.category;
}

/**
 * Stable key for one ask: same source, ref and revision → same key, so a
 * re-run producer never creates a second item or a second notification.
 * FNV-1a 64-bit keeps this pure and identical in Swift.
 */
export function approvalDedupeKey(
  source: ApprovalSource,
  sourceRef: string,
  revision: string
): string {
  const input = `${APPROVAL_CONTRACT}\u0000${source}\u0000${sourceRef}\u0000${revision}`;
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const bytes = new TextEncoder().encode(input);
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  return `apv_${hash.toString(16).padStart(16, '0')}`;
}

/** Idempotency key for one decision on one item. */
export function approvalDecisionKey(
  itemId: string,
  decision: ApprovalDecision
): string {
  return `${itemId}:${decision}`;
}

export interface ApprovalPushPayload {
  readonly aps: {
    readonly alert: { readonly title: string; readonly body: string };
    readonly category: string;
    readonly 'thread-id': ApprovalSource;
    readonly 'mutable-content': 1;
    readonly sound: 'default';
  };
  readonly approvalId: string;
  readonly deepLink: string;
  readonly imageUrl: string | null;
}

/** The alert for a new open item. Collapse id = item id (≤ 64 bytes). */
export function approvalPushPayload(item: ApprovalItem): ApprovalPushPayload {
  return {
    aps: {
      alert: { title: item.title, body: item.recommendation },
      category: approvalNotificationCategory(item.risk),
      'thread-id': item.source,
      'mutable-content': 1,
      sound: 'default',
    },
    approvalId: item.id,
    deepLink: item.deepLink,
    imageUrl: item.screenshotUrl,
  };
}

/**
 * Silent push sent when an item leaves `open` anywhere (web, another device,
 * default deadline, superseded) so every device removes the stale alert.
 */
export function approvalResolvedPayload(itemId: string) {
  return {
    aps: { 'content-available': 1 as const },
    type: APPROVAL_NOTIFICATION.resolvedType,
    approvalId: itemId,
  };
}

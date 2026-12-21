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
  'growth',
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

/** `expired` closes without a choice: the asker hears `cancel`. */
export type ApprovalState = 'open' | 'decided' | 'superseded' | 'expired';

/** Stored decision and UI label: Approve / Reject. */
export type ApprovalDecision = 'approve' | 'reject';

/**
 * The wire answer, 1:1 with MCP `ElicitResult.action` (core 2026-07-28):
 * accept = Approve, decline = Reject, cancel = closed without a choice.
 * A2A projects these onto `INPUT_REQUIRED` replies at the edge, never onto
 * `REJECTED` (that state means the agent refused the task).
 */
export const APPROVAL_ACTIONS = ['accept', 'decline', 'cancel'] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

/** Verbs a decide request may send: the wire actions plus legacy labels. */
export const APPROVAL_DECISION_VERBS = [
  ...APPROVAL_ACTIONS,
  'approve',
  'reject',
] as const;
export type ApprovalDecisionVerb = (typeof APPROVAL_DECISION_VERBS)[number];

export function approvalActionFromVerb(
  verb: ApprovalDecisionVerb
): ApprovalAction {
  if (verb === 'approve') return 'accept';
  if (verb === 'reject') return 'decline';
  return verb;
}

/** The stored decision for an action; `cancel` stores none. */
export function approvalDecisionForAction(
  action: ApprovalAction
): ApprovalDecision | null {
  if (action === 'accept') return 'approve';
  if (action === 'decline') return 'reject';
  return null;
}

/** What the asker hears back for a closed item; null while open or superseded. */
export function approvalActionOf(
  item: Pick<ApprovalItem, 'state' | 'decision'>
): ApprovalAction | null {
  if (item.state === 'decided') {
    return item.decision === 'approve' ? 'accept' : 'decline';
  }
  if (item.state === 'expired') return 'cancel';
  return null;
}

/** Who asked: an agent (A2A Agent Card / MCP client), a person, or the system. */
export interface ApprovalActor {
  readonly kind: 'agent' | 'human' | 'system';
  /** Stable id: Agent Card URL, MCP clientInfo name, thread or captain code. */
  readonly id: string;
  readonly displayName: string;
}

/** The protocol the ask arrived on, so the answer can resume the asker. */
export interface ApprovalOrigin {
  readonly protocol: 'internal' | 'mcp' | 'a2a';
  /** MCP Tasks task id or A2A task id. */
  readonly taskId: string | null;
  /** A2A context id. */
  readonly contextId: string | null;
  /**
   * MCP MRTR opaque `requestState`, echoed back unchanged. Attacker
   * controlled: never parsed or trusted by the inbox.
   */
  readonly requestState: string | null;
}

/**
 * Structured answer an item asks for, MCP elicitation form mode's restricted
 * schema: a flat object of string, number, boolean or enum properties. Form
 * mode never asks for secrets (invariant 3); those go out of band.
 */
export type ApprovalRequestedProperty =
  | {
      readonly type: 'string';
      readonly title?: string;
      readonly description?: string;
      readonly maxLength?: number;
    }
  | {
      readonly type: 'number' | 'integer';
      readonly title?: string;
      readonly description?: string;
      readonly minimum?: number;
      readonly maximum?: number;
    }
  | {
      readonly type: 'boolean';
      readonly title?: string;
      readonly description?: string;
    }
  | {
      readonly type: 'string';
      readonly enum: readonly string[];
      readonly title?: string;
      readonly description?: string;
    };

export interface ApprovalRequestedSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, ApprovalRequestedProperty>>;
  readonly required?: readonly string[];
}

export type ApprovalContentValue = string | number | boolean;
export type ApprovalContent = Readonly<Record<string, ApprovalContentValue>>;

/** Evidence as A2A Parts / MCP content blocks, passed through unchanged. */
export type ApprovalEvidencePart =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'file';
      readonly uri: string;
      readonly mimeType: string | null;
      readonly name: string | null;
    }
  | { readonly kind: 'data'; readonly data: Readonly<Record<string, unknown>> };

/**
 * What a `spend` yes would authorize, shaped so it can become an AP2
 * Checkout/Payment Mandate later (JOV-16675 signs these fields).
 */
export interface ApprovalSpend {
  /** Decimal string in major units ("12.50"), never a float. */
  readonly amount: string;
  /** ISO 4217. */
  readonly currency: string;
  readonly payee: string;
  readonly constraints: readonly string[];
  readonly expiresAt: string | null;
}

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
  /** Registered item type for the workspace (`item-types.ts`). */
  readonly itemType: string;
  readonly source: ApprovalSource;
  readonly actor: ApprovalActor | null;
  readonly origin: ApprovalOrigin | null;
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
  /** Null for a plain Approve / Reject ask. */
  readonly requestedSchema: ApprovalRequestedSchema | null;
  readonly evidence: readonly ApprovalEvidencePart[];
  readonly spend: ApprovalSpend | null;
  /** When the ask closes as `expired` (answer `cancel`) if nobody decides. */
  readonly expiresAt: string | null;
  /** W3C trace context of the asking run. */
  readonly traceparent: string | null;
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

/**
 * A silent default may never say yes to a guarded ask: MCP requires explicit
 * consent and AP2 verifiable intent. Producers' guarded approve defaults are
 * dropped by the queue.
 */
export function isDecisionDefaultAllowed(
  risk: ApprovalRisk,
  decisionDefault: ApprovalDecisionDefault | null
): boolean {
  return !(decisionDefault?.decision === 'approve' && isGuardedRisk(risk));
}

const TRACEPARENT =
  /^00-(?!0{32})[0-9a-f]{32}-(?!0{16})[0-9a-f]{16}-[0-9a-f]{2}$/u;

export function isTraceparent(value: string): boolean {
  return TRACEPARENT.test(value);
}

/** Accept content must match the item's requested schema exactly. */
export function isValidApprovalContent(
  schema: ApprovalRequestedSchema | null,
  content: ApprovalContent | null
): boolean {
  if (!schema) return content === null;
  const values = content ?? {};
  for (const key of schema.required ?? []) {
    if (!(key in values)) return false;
  }
  for (const [key, value] of Object.entries(values)) {
    const property = schema.properties[key];
    if (!property) return false;
    if ('enum' in property) {
      if (typeof value !== 'string' || !property.enum.includes(value)) {
        return false;
      }
      continue;
    }
    if (property.type === 'string') {
      if (typeof value !== 'string') return false;
      if (property.maxLength !== undefined && value.length > property.maxLength)
        return false;
    } else if (property.type === 'boolean') {
      if (typeof value !== 'boolean') return false;
    } else {
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
      if (property.type === 'integer' && !Number.isInteger(value)) return false;
      if (property.minimum !== undefined && value < property.minimum)
        return false;
      if (property.maximum !== undefined && value > property.maximum)
        return false;
    }
  }
  return true;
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

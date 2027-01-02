/**
 * Per-product item type registry for `jovie.approval/v1` (JOV-17585).
 *
 * The inbox core (states, decide API, audit, UI kit) is shared; each product
 * registers the item types it shows. `ov` is the Ovie company inbox, `customer`
 * the Jovie creator inbox. A producer opens items only of a type its workspace
 * registered; adding a type is a row here plus its producer.
 *
 * Pure module: shared by server, web client and tests.
 */

import type {
  ApprovalAction,
  ApprovalSource,
  ApprovalWorkspace,
} from './contract';

export interface ApprovalItemType {
  readonly id: string;
  readonly workspace: ApprovalWorkspace;
  readonly source: ApprovalSource;
  /** One line for the inbox filter and the audit view. */
  readonly label: string;
  /** Answers a person may give; `cancel` only where the source can take it. */
  readonly effect: string;
  readonly actions: readonly ApprovalAction[];
}

const DECIDE = ['accept', 'decline'] as const;

export const APPROVAL_ITEM_TYPES = [
  {
    id: 'ov.summer.card',
    workspace: 'ov',
    source: 'summer',
    label: 'Summer approval',
    effect: 'Release the Summer card for execution',
    actions: DECIDE,
  },
  {
    id: 'ov.linear.needs-tim',
    workspace: 'ov',
    source: 'linear',
    label: 'Linear: needs Tim',
    effect: 'Resolve the Linear decision request',
    actions: DECIDE,
  },
  {
    id: 'ov.visual.review',
    workspace: 'ov',
    source: 'visual',
    label: 'Visual QA',
    effect: 'Record the visual review result',
    actions: DECIDE,
  },
  {
    id: 'ov.design.proposal',
    workspace: 'ov',
    source: 'design',
    label: 'Design proposal',
    effect: 'Select the proposed design',
    actions: DECIDE,
  },
  {
    id: 'ov.certification',
    workspace: 'ov',
    source: 'certification',
    label: 'Certification',
    effect: 'Record the certification result',
    actions: DECIDE,
  },
  {
    id: 'ov.would-you-buy',
    workspace: 'ov',
    source: 'would-you-buy',
    label: 'Would you buy?',
    effect: 'Record a positive purchase signal',
    actions: DECIDE,
  },
  {
    id: 'ov.taste',
    workspace: 'ov',
    source: 'taste',
    label: 'Taste call',
    effect: 'Record the preferred option',
    actions: DECIDE,
  },
  {
    id: 'ov.bounded-action',
    workspace: 'ov',
    source: 'ovie-bounded',
    label: 'Ovie action',
    effect: 'Authorize the bounded action',
    actions: DECIDE,
  },
  {
    id: 'customer.profile-approval',
    workspace: 'customer',
    source: 'profile-approval',
    label: 'Profile change',
    effect: 'Apply the proposed profile change',
    actions: DECIDE,
  },
  {
    id: 'customer.connector-action',
    workspace: 'customer',
    source: 'connector-action',
    label: 'Connected account action',
    effect: 'Authorize the suggested account action',
    actions: DECIDE,
  },
  {
    id: 'customer.release-draft',
    workspace: 'customer',
    source: 'release-draft',
    label: 'Release draft',
    effect: 'Send the text to consenting fans',
    actions: DECIDE,
  },
] as const satisfies readonly ApprovalItemType[];

const BY_ID: ReadonlyMap<string, ApprovalItemType> = new Map(
  APPROVAL_ITEM_TYPES.map(type => [type.id, type])
);

/** The registered type, only when it belongs to this workspace and source. */
export function approvalItemType(
  id: string,
  workspace: ApprovalWorkspace,
  source: ApprovalSource
): ApprovalItemType | null {
  const type = BY_ID.get(id);
  return type && type.workspace === workspace && type.source === source
    ? type
    : null;
}

/** A source's default type in a workspace; null when it has none there. */
export function defaultApprovalItemType(
  workspace: ApprovalWorkspace,
  source: ApprovalSource
): ApprovalItemType | null {
  return (
    APPROVAL_ITEM_TYPES.find(
      type => type.workspace === workspace && type.source === source
    ) ?? null
  );
}

export function isApprovalActionAllowed(
  type: ApprovalItemType | null,
  action: ApprovalAction
): boolean {
  return type !== null && type.actions.includes(action);
}

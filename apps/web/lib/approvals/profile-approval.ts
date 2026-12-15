import 'server-only';

import { createHash } from 'node:crypto';
import type { ProfileActionApproval } from '@/lib/db/schema/profile-approvals';
import { PROFILE_ACTION_POLICY } from '@/lib/team/permissions';
import type { ApprovalRisk } from './contract';
import type { ProducedApproval } from './queue-types';

const PROFILE_APPROVAL_ACTIONS = {
  'links.mutate': { label: 'change profile links', risk: 'irreversible' },
  'handle.change': { label: 'change the profile handle', risk: 'irreversible' },
  'auth.change': {
    label: 'change profile authentication',
    risk: 'irreversible',
  },
  'membership.manage': {
    label: 'change team membership',
    risk: 'irreversible',
  },
  'broadcast.send': { label: 'send a broadcast', risk: 'outbound' },
} as const satisfies Record<
  keyof typeof PROFILE_ACTION_POLICY,
  { label: string; risk: ApprovalRisk }
>;

export function profileApprovalRevision(
  approval: Pick<ProfileActionApproval, 'updatedAt' | 'expiresAt'>,
  recipientUserId: string
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([approval.updatedAt, approval.expiresAt, recipientUserId])
    )
    .digest('hex')
    .slice(0, 32);
}

export function projectProfileApproval(
  approval: Pick<
    ProfileActionApproval,
    'id' | 'action' | 'createdAt' | 'updatedAt' | 'expiresAt'
  >,
  recipientUserId: string
): ProducedApproval {
  const { label, risk } = PROFILE_APPROVAL_ACTIONS[approval.action];
  return {
    sourceRef: approval.id,
    revision: profileApprovalRevision(approval, recipientUserId),
    title: `Allow a teammate to ${label}?`,
    recommendation: 'Approve only if you expect this change.',
    facts: [`This request expires at ${approval.expiresAt.toISOString()}.`],
    risk,
    screenshotUrl: null,
    decisionDefault: null,
    rank: 0,
    createdAt: approval.createdAt.toISOString(),
    payload: {},
  };
}

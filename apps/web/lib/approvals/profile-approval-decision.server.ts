import 'server-only';

import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { withDbSessionTx } from '@/lib/auth/session';
import type { DbOrTransaction } from '@/lib/db';
import { profileActionApprovals } from '@/lib/db/schema/profile-approvals';
import { decideProfileApproval } from '@/lib/team/approvals';
import type { ApprovalDecision } from './contract';
import { profileApprovalRevision } from './profile-approval';
import type { ApprovalDecisionAudit } from './queue';
import { closeProfileQueueItem } from './queue-store.server';

export async function decideQueuedProfileApproval(
  tx: DbOrTransaction,
  input: {
    approvalId: string;
    actorUserId: string;
    decision: ApprovalDecision;
    reason?: string;
    origin: { via: 'app'; revision: string } | { via: 'web' };
    audit?: ApprovalDecisionAudit;
  }
) {
  if (!z.uuid().safeParse(input.approvalId).success) {
    return { ok: false, reason: 'invalid' } as const;
  }
  const [approval] = await tx
    .select()
    .from(profileActionApprovals)
    .where(eq(profileActionApprovals.id, input.approvalId))
    .for('update');
  if (!approval) return { ok: false, reason: 'not_found' } as const;

  const revision = profileApprovalRevision(approval, input.actorUserId);
  if (input.origin.via === 'app' && input.origin.revision !== revision) {
    return { ok: false, reason: 'not_pending' } as const;
  }

  const result = await decideProfileApproval(tx, {
    approvalId: input.approvalId,
    actorUserId: input.actorUserId,
    decision: input.decision === 'approve' ? 'approved' : 'rejected',
    reason: input.reason,
  });
  if (!result.ok) return result;

  const closed = await closeProfileQueueItem(tx, {
    ...input,
    revision,
    via: input.origin.via,
    decidedAt: new Date(),
  });
  // Mobile acts on an existing item. Roll back if it was closed independently.
  if (input.origin.via === 'app' && !closed) {
    throw new Error('Profile approval queue item closed during decision');
  }
  return result;
}

export function decideNativeProfileApproval(input: {
  approvalId: string;
  actorUserId: string;
  decision: ApprovalDecision;
  revision: string;
  reason?: string;
  audit?: ApprovalDecisionAudit;
}) {
  return withDbSessionTx(
    tx =>
      decideQueuedProfileApproval(tx, {
        ...input,
        origin: { via: 'app', revision: input.revision },
      }),
    { clerkUserId: input.actorUserId }
  );
}

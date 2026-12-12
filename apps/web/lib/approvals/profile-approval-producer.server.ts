import 'server-only';

import { and, eq, gt, notExists, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { profileActionApprovals } from '@/lib/db/schema/profile-approvals';
import { creatorProfiles, userProfileClaims } from '@/lib/db/schema/profiles';
import { projectProfileApproval } from './profile-approval';
import type { ApprovalProducer } from './queue-types';

export const profileApprovalProducer: ApprovalProducer = {
  source: 'profile-approval',
  workspace: 'customer',
  unavailableIssue: 'Profile approvals are temporarily unavailable.',
  async produce({ identity: { recipientUserId }, now }) {
    // Mobile and web sessions use the application user UUID.
    const approvals = await db
      .select({
        id: profileActionApprovals.id,
        action: profileActionApprovals.action,
        createdAt: profileActionApprovals.createdAt,
        updatedAt: profileActionApprovals.updatedAt,
        expiresAt: profileActionApprovals.expiresAt,
      })
      .from(profileActionApprovals)
      .innerJoin(
        creatorProfiles,
        eq(creatorProfiles.id, profileActionApprovals.creatorProfileId)
      )
      .leftJoin(
        userProfileClaims,
        and(
          eq(userProfileClaims.creatorProfileId, creatorProfiles.id),
          eq(userProfileClaims.role, 'owner')
        )
      )
      .where(
        and(
          eq(profileActionApprovals.status, 'pending'),
          gt(profileActionApprovals.expiresAt, now),
          or(
            eq(userProfileClaims.userId, recipientUserId),
            and(
              eq(creatorProfiles.userId, recipientUserId),
              notExists(
                db
                  .select({ id: userProfileClaims.id })
                  .from(userProfileClaims)
                  .where(
                    eq(userProfileClaims.creatorProfileId, creatorProfiles.id)
                  )
              )
            )
          )
        )
      );
    return approvals.map(approval =>
      projectProfileApproval(approval, recipientUserId)
    );
  },
};

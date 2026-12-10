import {
  type CanonicalContactSourceRow,
  contactDedupeKey,
  deriveContactStage,
} from '@/lib/contacts/lifecycle';
import { resolvedContactDisplayName } from '@/lib/contacts/person-display-name';
import { isInternalOrTestAccountEmail } from '@/lib/utils/email';

export function latestDate(
  ...values: Array<Date | null | undefined>
): Date | null {
  let best: Date | null = null;
  for (const value of values) {
    if (!value) continue;
    if (!best || value > best) best = value;
  }
  return best;
}

function sourceRow(
  partial: Omit<CanonicalContactSourceRow, 'dedupeKey'> & {
    email?: string | null;
    handle?: string | null;
  }
): CanonicalContactSourceRow | null {
  const dedupeKey = contactDedupeKey({
    email: partial.email,
    handle: partial.handle,
  });
  if (!dedupeKey) return null;
  return { ...partial, dedupeKey };
}

function sourceIdentityFields(input: {
  displayName?: string | null;
  email?: string | null;
  handle?: string | null;
}) {
  return {
    displayName: resolvedContactDisplayName(input),
    email: input.email ?? null,
    handle: input.handle ?? null,
  };
}

type WaitlistRow = {
  id: string;
  fullName: string | null;
  emailNormalized: string | null;
  status: string | null;
  socialUrl: string | null;
  approvedAt: Date | null;
  invitedAt: Date | null;
  signedUpAt: Date | null;
  waitlistedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function waitlistSourceRow(
  entry: WaitlistRow
): CanonicalContactSourceRow | null {
  return sourceRow({
    stage: deriveContactStage({
      waitlistStatus: entry.status,
      outreachStarted: entry.status === 'invited',
    }),
    ...sourceIdentityFields({
      displayName: entry.fullName,
      email: entry.emailNormalized,
      handle: entry.socialUrl,
    }),
    avatarUrl: null,
    source: 'waitlist',
    sourceId: entry.id,
    stageAt: latestDate(
      entry.signedUpAt,
      entry.invitedAt,
      entry.approvedAt,
      entry.waitlistedAt,
      entry.createdAt
    ),
    activityAt: latestDate(entry.updatedAt, entry.createdAt),
    waitlistEntryId: entry.id,
  });
}

type LeadRow = {
  id: string;
  displayName: string | null;
  contactEmail: string | null;
  handle: string | null;
  status: string | null;
  outreachStatus: string | null;
  avatarUrl: string | null;
  creatorProfileId: string | null;
  signupUserId: string | null;
  approvedAt: Date | null;
  ingestedAt: Date | null;
  firstContactedAt: Date | null;
  signupAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function leadSourceRow(
  lead: LeadRow,
  emailByUserId: Map<string, string>
): CanonicalContactSourceRow | null {
  const outreachStarted =
    lead.outreachStatus === 'sent' ||
    lead.outreachStatus === 'dm_sent' ||
    lead.outreachStatus === 'queued' ||
    lead.firstContactedAt != null;
  const stage =
    lead.paidAt != null
      ? 'paying'
      : deriveContactStage({
          leadStatus: lead.status,
          leadSignedUp: lead.signupUserId != null || lead.signupAt != null,
          outreachStarted,
          profileExists: lead.creatorProfileId != null,
        });
  return sourceRow({
    stage,
    ...sourceIdentityFields({
      displayName: lead.displayName,
      email:
        lead.contactEmail ??
        (lead.signupUserId
          ? (emailByUserId.get(lead.signupUserId) ?? null)
          : null),
      handle: lead.handle,
    }),
    avatarUrl: lead.avatarUrl,
    source: 'lead',
    sourceId: lead.id,
    stageAt: latestDate(
      lead.paidAt,
      lead.signupAt,
      lead.firstContactedAt,
      lead.ingestedAt,
      lead.approvedAt,
      lead.createdAt
    ),
    activityAt: latestDate(lead.updatedAt, lead.createdAt),
    leadId: lead.id,
    creatorProfileId: lead.creatorProfileId,
    userId: lead.signupUserId,
  });
}

type UserRow = {
  id: string;
  name: string | null;
  email: string | null;
  userStatus: string | null;
  isPro: boolean | null;
  plan: string | null;
  stripeSubscriptionId: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function userSourceRow(user: UserRow): CanonicalContactSourceRow | null {
  const isPaying =
    user.stripeSubscriptionId != null &&
    !isInternalOrTestAccountEmail(user.email);
  return sourceRow({
    stage: deriveContactStage({
      userStatus: user.userStatus,
      userDeleted: user.deletedAt != null,
      isPaying,
    }),
    displayName: user.name,
    email: user.email,
    handle: null,
    avatarUrl: null,
    source: 'user',
    sourceId: user.id,
    stageAt: latestDate(user.deletedAt, user.createdAt),
    activityAt: latestDate(user.updatedAt, user.createdAt),
    userId: user.id,
  });
}

type ProfileRow = {
  id: string;
  userId: string | null;
  waitlistEntryId: string | null;
  usernameNormalized: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  isVerified: boolean | null;
  claimedAt: Date | null;
  dmSentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function profileSourceRow(
  profile: ProfileRow,
  emailByUserId: Map<string, string>,
  emailByWaitlistEntryId: Map<string, string>
): CanonicalContactSourceRow | null {
  const profileEmail =
    (profile.userId ? emailByUserId.get(profile.userId) : undefined) ??
    (profile.waitlistEntryId
      ? emailByWaitlistEntryId.get(profile.waitlistEntryId)
      : undefined) ??
    null;
  return sourceRow({
    stage: deriveContactStage({
      profileExists: true,
      profileClaimed: profile.claimedAt != null,
      certified: profile.isVerified === true,
      outreachStarted: profile.dmSentAt != null,
    }),
    displayName: profile.displayName ?? profile.usernameNormalized,
    email: profileEmail,
    handle: profile.usernameNormalized,
    avatarUrl: profile.avatarUrl,
    source: 'profile',
    sourceId: profile.id,
    stageAt: latestDate(profile.claimedAt, profile.createdAt),
    activityAt: latestDate(profile.updatedAt, profile.createdAt),
    creatorProfileId: profile.id,
    userId: profile.userId,
    waitlistEntryId: profile.waitlistEntryId,
  });
}

export const nonNull = <T>(row: T | null): row is T => row != null;

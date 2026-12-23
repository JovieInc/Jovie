import type {
  DistributionDraftHold,
  ReleaseDistributionDraft,
  ReleaseToRevenueRunStepOutputs,
} from '@/lib/release-to-revenue/types';

/** Fixture data only; no real run or artist. */
export const ARTIST = '00000000-0000-4000-8000-0000000000a1';
export const VISITOR = '00000000-0000-4000-8000-0000000000b2';
export const RUN = '00000000-0000-4000-8000-0000000000c3';
export const PROFILE = '00000000-0000-4000-8000-0000000000d4';
export const NOW = new Date('2026-12-28T12:00:00.000Z');

export function fixtureDraft(
  overrides: Partial<ReleaseDistributionDraft> = {}
): ReleaseDistributionDraft {
  return {
    id: 'sms-1',
    channel: 'sms',
    platform: 'sms',
    variant: 'sms_blast',
    body: 'Fixture Song is out now. Listen: https://jov.ie/l/fixture',
    status: 'pending',
    createdAt: '2026-12-27T09:00:00.000Z',
    ...overrides,
  };
}

export const SOCIAL_DRAFT = fixtureDraft({
  id: 'ig-1',
  channel: 'social_post',
  platform: 'instagram',
  variant: 'announcement',
  body: 'Fixture Song is out now.',
});

export const HOLDS: Record<
  DistributionDraftHold['code'],
  DistributionDraftHold
> = {
  'link-broken': {
    code: 'link-broken',
    reason: 'The release link in this draft is broken. Nothing was sent.',
    checkedAt: '2026-12-28T11:00:00.000Z',
  },
  'link-unchecked': {
    code: 'link-unchecked',
    reason: "We couldn't check the release link. Nothing was sent.",
    checkedAt: '2026-12-28T11:00:00.000Z',
  },
  'timing-out-of-date': {
    code: 'timing-out-of-date',
    reason: 'This draft says "out Friday" but the release is already out.',
    checkedAt: '2026-12-28T11:00:00.000Z',
  },
  'release-missing': {
    code: 'release-missing',
    reason: '"Fixture Song" is no longer in your catalog. Nothing was sent.',
    checkedAt: '2026-12-28T11:00:00.000Z',
  },
  'send-unconfirmed': {
    code: 'send-unconfirmed',
    reason:
      'Sending started, but there is no record of how it ended. It will not be sent again.',
    checkedAt: '2026-12-28T11:00:00.000Z',
  },
};

export function fixtureStepOutputs(
  items: readonly ReleaseDistributionDraft[],
  ownerUserId = ARTIST
): ReleaseToRevenueRunStepOutputs {
  return {
    releaseId: 'release-1',
    triggerSource: 'manual',
    triggeredAt: '2026-12-27T08:00:00.000Z',
    designPartner: { userId: ownerUserId, creatorProfileId: PROFILE },
    release: { title: 'Fixture Song' },
    distributionDrafts: {
      releaseLink: 'https://jov.ie/l/fixture',
      merchDropLink: null,
      items,
    },
  } as unknown as ReleaseToRevenueRunStepOutputs;
}

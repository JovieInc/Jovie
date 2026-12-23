import type { ReleaseDraftInboxItem } from '@/lib/approvals/release-draft-item';

/** Fixture data only; no real artist, run or fans. */
export const textDraft: ReleaseDraftInboxItem = {
  id: '00000000-0000-4000-8000-000000000101',
  revision: 'a'.repeat(32),
  title: 'Text your fans about "Fixture Song"?',
  facts: ['Goes to about 1,240 fans who agreed to get texts.'],
  payload: {
    runId: 'fixture-run',
    draftId: 'sms-1',
    releaseTitle: 'Fixture Song',
    channel: 'sms',
    platform: 'sms',
    body: 'Fixture Song is out now. Listen first: https://jov.ie/l/fixture Reply STOP to opt out.',
    approxRecipients: 1240,
    hold: null,
    editHref: '/app/releases',
  },
  send: null,
};

export const heldPost: ReleaseDraftInboxItem = {
  id: '00000000-0000-4000-8000-000000000102',
  revision: 'b'.repeat(32),
  title: 'Approve the Instagram post for "Fixture Song"?',
  facts: [
    "Jovie can't post to Instagram for you yet, so approving won't post it.",
  ],
  payload: {
    runId: 'fixture-run',
    draftId: 'ig-1',
    releaseTitle: 'Fixture Song',
    channel: 'social_post',
    platform: 'instagram',
    body: 'Fixture Song is out now. Stream it everywhere: https://jov.ie/l/fixture',
    approxRecipients: null,
    hold: {
      code: 'link-broken',
      reason:
        'The release link in this draft returned an error. Nothing was sent. Try again once the link works, or edit the draft.',
      checkedAt: '2026-12-28T11:00:00.000Z',
      source: 'approval',
    },
    editHref: '/app/releases',
  },
  send: null,
};

export const draftedBeforeChecks: ReleaseDraftInboxItem = {
  ...textDraft,
  id: '00000000-0000-4000-8000-000000000103',
  title: 'Text your fans about "Fixture Song"?',
  payload: {
    ...textDraft.payload,
    draftId: 'sms-old',
    hold: {
      code: 'drafted-before-checks',
      reason:
        'Jovie wrote this draft before it checked links and release dates. Nothing was sent. Reject this draft.',
      checkedAt: '2026-12-28T11:00:00.000Z',
      source: 'precheck',
    },
  },
};

export const unconfirmedText: ReleaseDraftInboxItem = {
  ...textDraft,
  id: '00000000-0000-4000-8000-000000000104',
  title: 'Sending started for "Fixture Song"',
  facts: [],
  send: { kind: 'unconfirmed' },
};

export const sentText: ReleaseDraftInboxItem = {
  ...textDraft,
  id: '00000000-0000-4000-8000-000000000105',
  send: { kind: 'sent', sent: 1212 },
};

export const stoppedText: ReleaseDraftInboxItem = {
  ...textDraft,
  id: '00000000-0000-4000-8000-000000000106',
  send: { kind: 'stopped', sent: 380, attempted: 1212 },
};

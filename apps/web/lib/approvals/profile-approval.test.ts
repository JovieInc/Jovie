import { describe, expect, it } from 'vitest';
import { RISKY_PROFILE_ACTIONS } from '@/lib/team/permissions';
import { createMemoryApprovalQueueStore } from './__tests__/queue.test-utils';
import { projectProfileApproval } from './profile-approval';
import { createApprovalQueue } from './queue';

const identity = { workspace: 'customer', recipientUserId: 'owner' } as const;
const approval = {
  id: 'profile-request',
  action: 'links.mutate',
  createdAt: new Date('2026-12-06T00:00:00Z'),
  updatedAt: new Date('2026-12-06T00:00:00Z'),
  expiresAt: new Date('2026-12-09T00:00:00Z'),
} as const;

describe('profile approvals in the customer queue', () => {
  it('maps all profile action risks on the server', () => {
    expect(
      Object.fromEntries(
        RISKY_PROFILE_ACTIONS.map(action => [
          action,
          projectProfileApproval(
            { ...approval, action },
            identity.recipientUserId
          ).risk,
        ])
      )
    ).toEqual({
      'links.mutate': 'irreversible',
      'handle.change': 'irreversible',
      'auth.change': 'irreversible',
      'membership.manage': 'irreversible',
      'broadcast.send': 'outbound',
    });
  });

  it('opens once per revision and supersedes a revised request', async () => {
    const { store } = createMemoryApprovalQueueStore();
    let ask = projectProfileApproval(approval, identity.recipientUserId);
    let sequence = 0;
    const queue = createApprovalQueue({
      store,
      clock: () => approval.createdAt,
      newId: () => String(++sequence),
      producers: [
        {
          source: 'profile-approval',
          workspace: 'customer',
          unavailableIssue: 'Unavailable',
          produce: async () => [ask],
        },
      ],
    });

    expect(await queue.refill(identity, { force: true })).toMatchObject({
      opened: 1,
    });
    expect(await queue.refill(identity, { force: true })).toMatchObject({
      opened: 0,
    });
    const [original] = await queue.listOpen(identity);
    expect(original).toMatchObject({
      sourceRef: approval.id,
      screenshotUrl: null,
    });

    ask = projectProfileApproval(
      {
        ...approval,
        updatedAt: new Date('2026-12-07T00:00:00Z'),
      },
      identity.recipientUserId
    );
    expect(await queue.refill(identity, { force: true })).toMatchObject({
      opened: 1,
      closed: 1,
    });
    const open = await queue.listOpen(identity);
    expect(open).toHaveLength(1);
    expect(open[0]?.revision).toBe(ask.revision);
    expect(await store.get(original!.id)).toMatchObject({
      state: 'superseded',
    });
  });
});

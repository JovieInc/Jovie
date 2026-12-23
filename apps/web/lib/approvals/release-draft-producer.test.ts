// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReleaseToRevenueRunStepOutputs } from '@/lib/release-to-revenue/types';
import { createMemoryApprovalQueueStore } from './__tests__/queue.test-utils';
import {
  ARTIST,
  fixtureDraft,
  fixtureStepOutputs,
  HOLDS,
  NOW,
  RUN,
  SOCIAL_DRAFT,
  VISITOR,
} from './__tests__/release-draft.fixtures';
import { createApprovalQueue } from './queue';
import { releaseDraftPayloadSchema } from './release-draft-item';

const harness = vi.hoisted(() => ({
  runs: [] as { id: string; stepOutputs: unknown }[],
  writes: 0,
  timing: { releaseDate: '2026-12-25' } as unknown,
  phones: ['+15550000001', '+15550000002'] as string[] | Error,
}));

vi.mock('@/lib/db', () => {
  const chain = {
    from: () => chain,
    where: async () => harness.runs,
  };
  const write = () => {
    harness.writes += 1;
    throw new Error('the producer must not write');
  };
  return {
    db: { select: () => chain, update: write, insert: write, delete: write },
  };
});
vi.mock('@/lib/db/queries/analytics', () => ({
  listConsentedSmsRecipientPhones: async () => {
    if (harness.phones instanceof Error) throw harness.phones;
    return harness.phones;
  },
}));
vi.mock('@/lib/release-to-revenue/draft-readiness', () => ({
  loadReleaseTiming: async () => harness.timing,
  findDraftTimingHold: ({ facts }: { facts: unknown }) =>
    facts ? null : HOLDS['release-missing'],
}));

const { releaseDraftProducer } = await import(
  './release-draft-producer.server'
);
const identity = { workspace: 'customer', recipientUserId: ARTIST } as const;

function setRun(stepOutputs: ReleaseToRevenueRunStepOutputs) {
  harness.runs = [{ id: RUN, stepOutputs }];
}

function queue() {
  const memory = createMemoryApprovalQueueStore();
  let ids = 0;
  return createApprovalQueue({
    store: memory.store,
    producers: [releaseDraftProducer],
    clock: () => NOW,
    newId: () => {
      ids += 1;
      return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`;
    },
  });
}

async function payloads() {
  const asks = await releaseDraftProducer.produce({ identity, now: NOW });
  return asks.map(ask => releaseDraftPayloadSchema.parse(ask.payload));
}

describe('release draft producer', () => {
  beforeEach(() => {
    harness.writes = 0;
    harness.timing = { releaseDate: '2026-12-25' };
    harness.phones = ['+15550000001', '+15550000002'];
    setRun(fixtureStepOutputs([fixtureDraft(), SOCIAL_DRAFT]));
  });

  it('opens one item per pending draft with the audience count', async () => {
    const items = await payloads();
    expect(items.map(item => [item.draftId, item.approxRecipients])).toEqual([
      ['sms-1', 2],
      ['ig-1', null],
    ]);
    expect(items.every(item => item.hold === null)).toBe(true);
  });

  it('opens nothing new on a second refill of the same drafts', async () => {
    const inbox = queue();
    await inbox.refill(identity, { force: true });
    const first = await inbox.listOpen(identity);
    await inbox.refill(identity, { force: true });
    const second = await inbox.listOpen(identity);
    expect(second.map(item => [item.id, item.revision])).toEqual(
      first.map(item => [item.id, item.revision])
    );
    expect(first).toHaveLength(2);
  });

  it('keeps the item when a release goes missing after it opened', async () => {
    const inbox = queue();
    await inbox.refill(identity, { force: true });
    const before = await inbox.listOpen(identity);
    harness.timing = null;
    await inbox.refill(identity, { force: true });
    const after = await inbox.listOpen(identity);
    expect(after.map(item => item.id)).toEqual(before.map(item => item.id));
  });

  it('opens a new revision once an approval saved a hold', async () => {
    const inbox = queue();
    await inbox.refill(identity, { force: true });
    const [before] = await inbox.listOpen(identity);
    setRun(
      fixtureStepOutputs([
        fixtureDraft({ hold: HOLDS['link-broken'] }),
        SOCIAL_DRAFT,
      ])
    );
    await inbox.refill(identity, { force: true });
    const open = await inbox.listOpen(identity);
    const held = open.find(item => item.sourceRef === before?.sourceRef);
    expect(held?.revision).not.toBe(before?.revision);
    expect(releaseDraftPayloadSchema.parse(held?.payload).hold?.code).toBe(
      'link-broken'
    );
  });

  it('skips a run made for someone else', async () => {
    setRun(fixtureStepOutputs([fixtureDraft()], VISITOR));
    expect(await payloads()).toEqual([]);
  });

  it('skips decided drafts and shows nothing when the count fails', async () => {
    harness.phones = new Error('analytics down');
    setRun(
      fixtureStepOutputs([
        fixtureDraft(),
        { ...SOCIAL_DRAFT, status: 'rejected' },
      ])
    );
    const items = await payloads();
    expect(items).toHaveLength(1);
    expect(items[0]?.approxRecipients).toBeNull();
  });

  it('holds drafts written before the checks, read-only', async () => {
    setRun(
      fixtureStepOutputs([
        fixtureDraft({ createdAt: '2026-12-20T09:00:00.000Z' }),
        { ...SOCIAL_DRAFT, createdAt: '2026-12-20T09:00:00.000Z' },
      ])
    );
    const asks = await releaseDraftProducer.produce({ identity, now: NOW });
    const items = asks.map(ask => releaseDraftPayloadSchema.parse(ask.payload));
    expect(items.map(item => item.hold?.code)).toEqual([
      'drafted-before-checks',
      'drafted-before-checks',
    ]);
    expect(asks.every(ask => ask.requestedSchema === null)).toBe(true);
    expect(harness.writes).toBe(0);
  });

  it('shows a release-missing precheck hold without saving it', async () => {
    harness.timing = null;
    const items = await payloads();
    expect(items.map(item => item.hold?.code)).toEqual([
      'release-missing',
      'release-missing',
    ]);
    expect(items.every(item => item.hold?.source === 'precheck')).toBe(true);
    expect(harness.writes).toBe(0);
  });

  it('keeps a send that may have gone out in view once its claim is past the lease', async () => {
    const claimed = (checkedAt: string) =>
      fixtureDraft({
        status: 'approved',
        hold: { ...HOLDS['send-unconfirmed'], checkedAt },
      });

    setRun(fixtureStepOutputs([claimed('2026-12-28T11:59:00.000Z')]));
    expect(await payloads()).toEqual([]);

    setRun(fixtureStepOutputs([claimed('2026-12-28T11:50:00.000Z')]));
    const asks = await releaseDraftProducer.produce({ identity, now: NOW });
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({
      title: 'Sending started for "Fixture Song"',
      requestedSchema: null,
      facts: [],
      expiresAt: '2027-01-04T11:50:00.000Z',
    });
    expect(releaseDraftPayloadSchema.parse(asks[0]?.payload).hold?.code).toBe(
      'send-unconfirmed'
    );
  });
});

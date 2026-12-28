import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyReview, type ScoutCommand } from '@/lib/leads/scout';
import {
  listScoutRows,
  projectScoutRows,
  saveScoutReview,
} from '@/lib/leads/scout-store.server';

const { tx, lock, writes } = vi.hoisted(() => ({
  tx: { select: vi.fn(), insert: vi.fn() },
  lock: vi.fn(),
  writes: vi.fn(),
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (work: (arg: typeof tx) => unknown) => work(tx),
}));

const artist = {
  id: '7cc3db9d-6315-487d-ab66-c4cdb6c9531c',
  creatorProfileId: '144822d9-af0c-4588-b385-8fac74b737ba',
  displayName: 'Cobalt Envelope',
  linktreeHandle: 'cobalt-north',
  instagramHandle: null,
  bio: null,
  hasRepresentation: false,
  contactEmail: 'hello@cobalt.example.jp',
  emailInvalid: false,
  emailSuspicious: false,
};
const second = {
  ...artist,
  id: 'a018eaf9-196d-4b48-ab40-87952ab0b827',
  linktreeHandle: 'cobalt-south',
};
const ids = [artist.id, second.id];
const today = '2026-12-27';
const [first] = projectScoutRows([artist], [], ids, today);
const command: ScoutCommand = {
  leadId: artist.id,
  identity: first.identity,
  revision: 0,
  action: {
    type: 'pick',
    pick: { purpose: 'Friday song', endsOn: '2027-01-01' },
  },
};

describe('scout transactions', () => {
  const stored: { leadId: string; metadata: Record<string, unknown> }[] = [];
  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date(`${today}T10:00:00Z`));
    stored.length = 0;
    vi.clearAllMocks();
    lock.mockResolvedValue([artist, second]);
    tx.select.mockImplementation((fields: Record<string, unknown>) => ({
      from: () => ({
        where: () =>
          'metadata' in fields
            ? stored
            : {
                getSQL: () => ({}),
                orderBy: () => Object.assign([artist, second], { for: lock }),
              },
      }),
    }));
    writes.mockImplementation(row => ({
      onConflictDoUpdate: () => {
        stored.splice(0, stored.length, row);
      },
    }));
    tx.insert.mockReturnValue({ values: writes });
    return () => {
      vi.useRealTimers();
    };
  });

  it('separates namesakes, shares the reservation only for linked identities and detects a shared manager login', () => {
    const manager = { ...second, contactEmail: 'management@cobalt.example.jp' };
    const review = {
      ...emptyReview(),
      pick: { purpose: 'Song test', endsOn: today },
    };
    const saved = [{ leadId: artist.id, metadata: { review } }];
    const separate = projectScoutRows(
      [artist, { ...manager, creatorProfileId: null }],
      saved,
      ids,
      today
    );
    expect(separate[1].pick).toBeNull();
    expect(separate[0].holds.represented).toBe(false);
    const linked = projectScoutRows([artist, manager], saved, ids, today);
    expect(linked[1].pick).toEqual(review.pick);
    expect(linked[0].holds.represented).toBe(true);
  });

  it('locks aliases before claiming and refuses the subsequent pick without a write', async () => {
    expect(await saveScoutReview('operator', command)).toEqual({ revision: 1 });
    expect(lock).toHaveBeenCalledWith('update');
    const [alias] = await listScoutRows('operator', [second.id]);
    const denial = await saveScoutReview('operator', {
      ...command,
      leadId: second.id,
      identity: alias.identity,
    });
    expect(denial).toMatchObject({
      error: expect.stringContaining('Friday song'),
    });
    expect(writes).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(stored)).not.toContain(artist.contactEmail);
  });

  it('blocks stale identity, unsourced notes and damaged state rather than resetting it', async () => {
    expect(
      await saveScoutReview('operator', {
        ...command,
        identity: 'b'.repeat(64),
      })
    ).toHaveProperty('error');
    expect(
      await saveScoutReview('operator', {
        ...command,
        action: { type: 'draft', text: 'Test note' },
      })
    ).toHaveProperty('error');
    stored.push({ leadId: artist.id, metadata: {} });
    await expect(listScoutRows('operator', ids)).rejects.toThrow();
    expect(writes).not.toHaveBeenCalled();
  });

  it('inserts a distinct score receipt that a later review never updates', async () => {
    const review = {
      ...emptyReview(),
      checks: {
        adult: 'yes',
        proof: {
          date: today,
          url: 'https://journal.example.jp/profile',
          status: 'confirmed',
        },
        address: 'yes',
        unrepresented: 'yes',
        unrelated: 'yes',
      },
    };
    stored.push({
      leadId: artist.id,
      metadata: { review, identity: first.identity },
    });
    expect(
      await saveScoutReview('operator', {
        ...command,
        action: { type: 'draft', text: 'A draft' },
      })
    ).toEqual({ revision: 1 });
    expect(writes).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        eventType: 'scout.draft:1',
        metadata: expect.objectContaining({
          actorId: 'operator',
          review: expect.objectContaining({
            lastDraft: {
              at: '2026-12-27T10:00:00.000Z',
              text: 'A draft',
              score: { spending: 0, momentum: 0 },
            },
          }),
        }),
      })
    );
    await saveScoutReview('operator', { ...command, revision: 1 });
    expect(writes).toHaveBeenCalledTimes(3);
    expect(writes.mock.calls[2][0].eventType).toBe('scout.review');
    expect(
      projectScoutRows(
        [{ ...artist, contactEmail: null }],
        stored,
        ids,
        today
      )[0].checks.address
    ).toBe('unknown');
  });
});

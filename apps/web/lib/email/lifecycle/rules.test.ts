import { describe, expect, it, vi } from 'vitest';
import { createFounderWelcomeLedger } from '@/lib/founder-welcome/ledger';
import { type ReviewPath, reviewedNote } from '@/lib/founder-welcome/note';
import { memoryRecordBackend } from '@/lib/ovie/mcp/store';
import type { SummerCardInput } from '@/lib/ovie/summer-cards';
import { activation, founderMode, standing, start } from './activation';
import { choose, type Facts } from './rules';
import { type Dependencies, deliver } from './runner';

const day = 86400000;
const now = Date.parse('2026-03-08T17:00:00Z');
const active = {
  confirm: 1,
  'founder-live': 1,
  'founder-paid': 1,
  'founder-code': 1,
  'founder-checkout': 1,
  checkout: 1,
  share: 1,
  fan: 1,
  week: 1,
};
const f: Facts = {
  email: 'owner@example.org',
  userId: 'user',
  early: false,
  entryId: 'entry',
  profileId: 'profile',
  name: null,
  handle: 'sample',
  zone: null,
  started: now - day,
  pageCreated: now - day,
  finished: now - day,
  checkout: now - day,
  code: 'ABC123',
  visits: 0,
  taps: 0,
  fans: 0,
  paid: false,
  live: false,
  replied: false,
  support: false,
  suppressed: false,
  welcomed: false,
};
const live = { ...f, live: true, published: now - 3 * day };
const news = { ...live, published: now - 7 * day, visits: 1, firstFan: now };
function fake(next: Facts): Dependencies {
  const backend = memoryRecordBackend();
  const ledger = createFounderWelcomeLedger(backend);
  return {
    store: {
      get: key => backend.get(key),
      setIfAbsent: (key, value) => backend.setIfAbsent(key, value, 86400),
      compareAndSet: (key, expected, value) =>
        backend.compareAndSet(key, expected, value, 86400),
    },
    load: async () => next,
    unsubscribe: () => 'https://example.org/stop',
    now: () => new Date(now),
    send: vi.fn(async () => ({
      status: 'sent' as const,
      stream: 'founder' as const,
      from: 'sample',
      messageId: 'id',
    })),
    mark: vi.fn(),
    founder: vi.fn(async () => ({ ledger, review: async () => 'Tim' })),
  };
}

const page = { ...live, published: now - day, checkout: undefined };
const checkout = { ...f, code: null, early: true };
describe('lifecycle stops', () => {
  it('activates exactly four purposes at the UTC boundary', () => {
    expect(activation(start - 1)).toEqual({});
    expect(activation(start)).toEqual({
      confirm: start,
      share: start,
      fan: start,
      week: start,
    });
    for (const id of standing) {
      const active = activation(start);
      delete active[id];
      for (const data of [f, live, news])
        expect(
          choose(
            {
              ...data,
              started: start,
              pageCreated: start,
              finished: start,
              published: start,
              firstFan: start,
            },
            active,
            start + 7 * day,
            {}
          )
        ).not.toContain(id);
    }
  });
  it('never backfills accounts or pages', () => {
    expect(activation(now)).toEqual({});
    for (const before of [{ started: 1 }, { pageCreated: 1 }, { published: 1 }])
      for (const data of [f, live, news])
        expect(
          choose(
            { ...data, ...before },
            { confirm: 2, share: 2, fan: 2, week: 2 },
            now,
            {}
          )
        ).toEqual([]);
    expect(founderMode).toBe('by-hand');
    for (const data of [page, f, live, news])
      expect(
        choose(
          data,
          Object.fromEntries(Object.keys(active).map(k => [k, now + 1])),
          now,
          {}
        )
      ).toEqual([]);
  });
  it('sends the step once after 90 minutes with a live code only', () => {
    expect(choose({ ...f, finished: now - 5400000 }, active, now, {})).toEqual([
      'confirm',
    ]);
    expect(
      choose({ ...f, finished: now - 5399999 }, active, now, {})
    ).not.toContain('confirm');
    expect(choose({ ...f, code: null }, active, now, {})).not.toContain(
      'confirm'
    );
    expect(choose(live, active, now, {})).not.toContain('confirm');
  });
  it('waits for local mornings across DST and defaults to Pacific', () => {
    expect(choose(page, active, now - 31 * 60000, {})).toEqual([]);
    expect(choose(page, active, now - 30 * 60000, {})).toEqual([
      'founder-live',
    ]);
    expect(
      choose({ ...page, zone: 'America/New_York' }, active, now - 3600000, {})
    ).toEqual(['founder-live']);
    expect(
      choose({ ...checkout, early: false, zone: 'bad' }, active, now - 1, {})
    ).toEqual([]);
    expect(choose({ ...checkout, early: false }, active, now, {})).toEqual([
      'checkout',
    ]);
  });
  it('replaces checkout only before twenty payers with that purpose enabled', () => {
    expect(choose(checkout, active, now, {})).toEqual(['founder-checkout']);
    expect(choose(checkout, { checkout: 1 }, now, {})).toEqual(['checkout']);
    expect(choose({ ...checkout, paid: true }, active, now, {})).toEqual([]);
    expect(choose({ ...page, paid: true }, active, now, {})).toEqual([
      'founder-paid',
    ]);
    expect(
      choose({ ...page, paid: true }, active, now, {
        'founder-code': now - day,
      })
    ).toEqual([]);
  });
  it('requires a full day after confirm and no proof or same-day more request', () => {
    const history = { confirm: now - day };
    expect(choose(f, active, now, history)).toEqual(['founder-code']);
    expect(choose(f, active, now - 1, history)).not.toContain('founder-code');
    expect(choose({ ...f, more: now }, active, now, history)).not.toContain(
      'founder-code'
    );
    expect(choose({ ...f, code: null }, active, now, history)).not.toContain(
      'founder-code'
    );
  });
  it('reserves the day for checkout ahead of share and excludes steps and news from the fortnight', () => {
    expect(choose(live, active, now - 60000, {})).toEqual([]);
    expect(choose(live, active, now, {})).toEqual(['checkout']);
    expect(choose(live, active, now, { checkout: now })).toEqual([]);
    expect(
      choose(live, active, now, {
        checkout: now - day,
        confirm: now - day,
        'founder-code': now - 2 * day,
        week: now,
        fan: now,
      })
    ).toEqual(['share']);
    expect(
      choose({ ...f, checkout: undefined }, active, now, {
        checkout: now - day,
        share: now - 2 * day,
        'founder-code': now - day,
      })
    ).toEqual(['confirm']);
    expect(choose(news, active, now, { confirm: now })).toEqual([
      'fan',
      'week',
    ]);
  });
  it.each([
    ['America/New_York', '2026-03-08T14:00:00Z'],
    [null, '2026-03-08T17:00:00Z'],
  ] as const)(
    'waits until 10 local on day three for share in %s',
    (zone, boundary) => {
      const ten = Date.parse(boundary);
      expect(choose({ ...live, zone }, { share: 1 }, ten - 1, {})).toEqual([]);
      expect(choose({ ...live, zone }, { share: 1 }, ten, {})).toEqual([
        'share',
      ]);
    }
  );
  it('requires zero visits on day three and real visits on day seven', () => {
    expect(choose(live, { share: 1 }, now, {})).toEqual(['share']);
    expect(choose({ ...live, visits: 1 }, { share: 1 }, now, {})).toEqual([]);
    expect(choose({ ...live, live: false }, { share: 1 }, now, {})).toEqual([]);
    expect(choose({ ...news, visits: 0 }, { week: 1 }, now, {})).toEqual([]);
    expect(choose(news, { week: 1 }, now + day, {})).toEqual([]);
  });
  it.each(['replied', 'support'] as const)(
    'stops after %s but keeps news',
    field => {
      for (const data of [page, checkout, f, live])
        expect(choose({ ...data, [field]: true }, active, now, {})).toEqual([]);
      expect(choose({ ...news, [field]: true }, active, now, {})).toEqual([
        'fan',
        'week',
      ]);
    }
  );
  it('stops everything after unsubscribe', () => {
    for (const data of [page, checkout, f, live, news])
      expect(choose({ ...data, suppressed: true }, active, now, {})).toEqual(
        []
      );
  });
  it('honours both welcome markers', async () => {
    const deps = fake(page);
    await (await deps.founder()).ledger.markSent('entry', new Date(now));
    expect(await deliver(deps, active, page, 'founder-live')).toBe(false);
    expect(choose({ ...page, welcomed: true }, active, now, {})).toEqual([]);
    expect(deps.send).not.toHaveBeenCalled();
  });
  it('claims once across concurrent workers and replays', async () => {
    const deps = fake(news);
    await Promise.all([1, 2, 3].map(() => deliver(deps, active, news, 'fan')));
    await deliver(deps, active, news, 'fan');
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(deps.founder).not.toHaveBeenCalled();
  });
  it('rechecks payment, proof, support, visits and suppression', async () => {
    for (const [id, data, change] of [
      ['confirm', f, { code: null }],
      ['checkout', f, { paid: true }],
      ['share', live, { visits: 1 }],
      ['founder-live', page, { support: true }],
      ['fan', news, { suppressed: true }],
    ] as const) {
      const deps = fake({ ...data, ...change });
      expect(await deliver(deps, { [id]: 1 }, data, id)).toBe(false);
      expect(deps.send).not.toHaveBeenCalled();
    }
  });
  it('changes to paid before sending and stamps the person once', async () => {
    const deps = fake({ ...page, paid: true });
    await deliver(deps, active, page, 'founder-live');
    expect(deps.send).not.toHaveBeenCalled();
    await deliver(deps, active, { ...page, paid: true }, 'founder-paid');
    expect(deps.send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'Jovie Pro' })
    );
    expect(deps.mark).toHaveBeenCalledOnce();
  });
  it('files by hand, rejects a missing music line and uses only the founder edit', async () => {
    const drafts: SummerCardInput[] = [];
    const cards: ReviewPath = {
      read: async () => null,
      file: async input => {
        drafts.push(input);
      },
    };
    expect(
      await reviewedNote('founder-live', page, 'by-hand', cards)
    ).toBeNull();
    expect(drafts[0].facts?.[0]).toContain('Line:');
    expect(
      await reviewedNote('founder-paid', page, 'automatic', cards)
    ).toBeNull();
    expect(drafts[1].facts?.[0]).toContain('Line:');
    expect(
      await reviewedNote('founder-code', page, 'automatic', cards)
    ).toContain('Stuck on the code?');
    const card = {
      kind: 'outbound',
      recipient: page.email,
      status: 'approved',
      body: drafts[0].body,
      resolution: 'founder',
      comment: null,
    } as const;
    cards.read = async () => card;
    expect(
      await reviewedNote('founder-live', page, 'by-hand', cards)
    ).toBeNull();
    cards.read = async () => ({
      ...card,
      comment: 'Line: I liked your new song.',
    });
    expect(
      await reviewedNote('founder-live', page, 'by-hand', cards)
    ).toContain('I liked your new song.');
    expect(
      await reviewedNote('founder-paid', page, 'by-hand', cards)
    ).toBeNull();
  });
});

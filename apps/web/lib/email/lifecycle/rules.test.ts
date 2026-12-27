import { describe, expect, it, vi } from 'vitest';
import { createFounderWelcomeLedger } from '@/lib/founder-welcome/ledger';
import { memoryRecordBackend } from '@/lib/ovie/mcp/store';
import { activation } from './activation';
import { choose, due, type Facts } from './rules';
import { type Dependencies, deliver } from './runner';

const day = 86400000;
const now = Date.parse('2026-03-08T17:00:00Z');
const active = {
  confirm: 1,
  founder: 1,
  checkout: 1,
  share: 1,
  fan: 1,
  week: 1,
};
const f: Facts = {
  email: 'owner@example.org',
  userId: 'user',
  entryId: 'entry',
  profileId: 'profile',
  name: null,
  handle: 'sample',
  zone: null,
  started: now - day,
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
  return {
    store: memoryRecordBackend(),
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
  };
}
describe('lifecycle stops', () => {
  it('ships held and ignores events before activation', () => {
    expect(activation()).toEqual({});
    for (const data of [f, live, news])
      expect(
        due(
          data,
          Object.fromEntries(Object.keys(active).map(k => [k, now + 1])),
          now
        )
      ).toEqual([]);
  });
  it('checks the live code and the 90 minute boundary', () => {
    expect(due({ ...f, finished: now - 5400000 }, active, now)[0]).toBe(
      'confirm'
    );
    expect(due({ ...f, finished: now - 5399999 }, active, now)).not.toContain(
      'confirm'
    );
    expect(due({ ...f, code: null }, active, now)).not.toContain('confirm');
  });
  it('uses local mornings across DST and Pacific by default', () => {
    expect(due(f, active, now - 31 * 60000)).toEqual(['confirm']);
    expect(due(f, active, now - 30 * 60000)).toEqual(['confirm', 'founder']);
    expect(due({ ...f, zone: 'bad' }, active, now)).toEqual([
      'confirm',
      'founder',
      'checkout',
    ]);
    expect(
      due({ ...f, zone: 'America/New_York' }, active, now - 3600000)
    ).toContain('checkout');
    expect(due(f, active, now + day)).toEqual(['confirm']);
  });
  it('orders reminders, caps each day and the fortnight, and exempts news', () => {
    expect(choose(live, active, now, {})).toEqual(['checkout']);
    expect(choose(f, active, now, { confirm: now })).toEqual([]);
    expect(
      choose(live, active, now, {
        checkout: now - day,
        founder: now - 2 * day,
        confirm: now - 3 * day,
      })
    ).toEqual([]);
    expect(choose(news, active, now, { confirm: now })).toEqual([
      'fan',
      'week',
    ]);
    expect(choose(f, active, now, { fan: now, week: now })).toContain(
      'founder'
    );
  });
  it('requires a public page with no visits on day three and visits on day seven', () => {
    expect(due({ ...live, visits: 1 }, active, now)).not.toContain('share');
    expect(due({ ...live, live: false }, active, now)).not.toContain('share');
    expect(due({ ...news, visits: 0 }, active, now)).not.toContain('week');
    expect(due(news, active, now + day)).not.toContain('week');
  });
  it.each(['replied', 'support'] as const)(
    'stops nudges after %s but keeps news',
    field => {
      expect(due({ ...f, [field]: true }, active, now)).toEqual([]);
      expect(due({ ...news, [field]: true }, active, now)).toEqual([
        'fan',
        'week',
      ]);
    }
  );
  it('stops everything after unsubscribe', () => {
    for (const data of [f, news, live])
      expect(due({ ...data, suppressed: true }, active, now)).toEqual([]);
  });
  it('honours the old founder ledger and user stamp', async () => {
    const deps = fake(f);
    await createFounderWelcomeLedger(deps.store).markSent(
      'entry',
      new Date(now)
    );
    expect(await deliver(deps, { founder: 1 }, f, 'founder')).toBe(false);
    expect(due({ ...f, welcomed: true }, active, now)).not.toContain('founder');
    expect(deps.send).not.toHaveBeenCalled();
  });
  it('claims once across concurrent workers and replays', async () => {
    const deps = fake(news);
    await Promise.all([1, 2, 3].map(() => deliver(deps, active, news, 'fan')));
    await deliver(deps, active, news, 'fan');
    expect(deps.send).toHaveBeenCalledTimes(1);
  });
  it('rechecks proof, payment, visits, support and unsubscribe after claiming', async () => {
    for (const [id, data, change] of [
      ['confirm', f, { code: null }],
      ['checkout', f, { paid: true }],
      ['share', live, { visits: 1 }],
      ['founder', f, { support: true }],
      ['fan', news, { suppressed: true }],
    ] as const) {
      const deps = fake({ ...data, ...change });
      expect(await deliver(deps, { [id]: 1 }, data, id)).toBe(false);
      expect(deps.send).not.toHaveBeenCalled();
    }
  });
  it('switches to paid at the last check and marks the person', async () => {
    const deps = fake({ ...f, paid: true });
    await deliver(deps, { founder: 1 }, f, 'founder');
    expect(deps.send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'thank you' })
    );
    expect(deps.mark).toHaveBeenCalledOnce();
  });
});

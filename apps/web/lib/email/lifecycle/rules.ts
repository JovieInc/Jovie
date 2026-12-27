import type { RecordBackend } from '@/lib/ovie/mcp/store';
import type { Content, Purpose } from './templates';

const day = 86400000;
export const order = ['confirm', 'founder', 'checkout', 'share'] as const;
export type Activation = Partial<Record<Purpose, number>>;
export interface Facts extends Content {
  userId: string;
  profileId: string;
  entryId: string | null;
  email: string;
  handle: string;
  zone: string | null;
  started: number;
  finished?: number;
  published?: number;
  checkout?: number;
  firstFan?: number;
  welcomed: boolean;
  suppressed: boolean;
  replied: boolean;
  support: boolean;
}
export function local(date: number, zone: string | null) {
  let formatter: Intl.DateTimeFormat;
  const options = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  } as const;
  try {
    formatter = new Intl.DateTimeFormat('en-GB', {
      ...options,
      timeZone: zone || 'America/Los_Angeles',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-GB', {
      ...options,
      timeZone: 'America/Los_Angeles',
    });
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map(p => [p.type, p.value])
  );
  return {
    day: Date.UTC(+parts.year, +parts.month - 1, +parts.day) / day,
    minutes: +parts.hour * 60 + +parts.minute,
  };
}
export function due(f: Facts, active: Activation, now: number) {
  if (f.suppressed) return [];
  const today = local(now, f.zone);
  const elapsed = (t: number) => today.day - local(t, f.zone).day;
  const result: Purpose[] = [];
  function add(id: Purpose, t: number | undefined, condition: boolean) {
    if (
      t &&
      active[id] !== undefined &&
      t >= active[id] &&
      t <= now &&
      condition
    )
      result.push(id);
  }
  if (!f.replied && !f.support) {
    add(
      'confirm',
      f.finished,
      !!f.code && !f.live && !!f.finished && now - f.finished >= 90 * 60000
    );
    const start = f.live ? f.published : f.started;
    add(
      'founder',
      start,
      !f.welcomed && !!start && elapsed(start) === 1 && today.minutes >= 570
    );
    add(
      'checkout',
      f.checkout,
      !f.paid &&
        !!f.checkout &&
        elapsed(f.checkout) === 1 &&
        today.minutes >= 600
    );
    add(
      'share',
      f.published,
      f.live && !!f.published && elapsed(f.published) === 3 && f.visits === 0
    );
  }
  add('fan', f.firstFan, !!f.firstFan);
  add(
    'week',
    f.published,
    f.live &&
      !!f.published &&
      now - f.published >= 7 * day &&
      now - f.published < 8 * day &&
      f.visits > 0
  );
  return result;
}

export type History = Partial<Record<Purpose, number>>;
export function choose(
  f: Facts,
  active: Activation,
  now: number,
  history: History,
  newsOnly = false
) {
  const prior = order
    .map(id => history[id])
    .filter((t): t is number => t !== undefined);
  const today = local(now, f.zone).day;
  const capped =
    prior.some(t => local(t, f.zone).day === today) ||
    (now < f.started + 14 * day && prior.length >= 3);
  // Don't spend today's slot on a midnight share before a 10am checkout.
  const checkoutToday =
    !!f.checkout &&
    active.checkout !== undefined &&
    f.checkout >= active.checkout &&
    !history.checkout &&
    !f.paid &&
    today - local(f.checkout, f.zone).day === 1;
  return due(f, active, now).filter(
    id =>
      history[id] === undefined &&
      (id !== 'share' || !checkoutToday) &&
      (id === 'fan' || (!newsOnly && (id === 'week' || !capped)))
  );
}

// A single CAS covers both the purpose and the cross-purpose daily cap.
// Keep an ambiguous delivery claimed even after provider idempotency expires.
export async function claim(
  store: RecordBackend,
  f: Facts,
  id: Purpose,
  active: Activation,
  now: number
) {
  const key = 'lifecycle:person:' + f.userId;
  const previous = (await store.get(key)) as History | null;
  const allowed = choose(f, active, now, previous ?? {});
  if (
    !allowed.includes(id) ||
    (id !== 'week' && id !== 'fan' && allowed[0] !== id)
  )
    return null;
  const next = { ...previous, [id]: now };
  const ttl = 10 * 365 * 86400;
  const ok = previous
    ? await store.compareAndSet(key, previous, next, ttl)
    : await store.setIfAbsent(key, next, ttl);
  if (!ok) return null;
  return async () => {
    const current = (await store.get(key)) as History;
    if (current?.[id] !== now) return;
    const restored = { ...current };
    delete restored[id];
    await store.compareAndSet(key, current, restored, ttl);
  };
}

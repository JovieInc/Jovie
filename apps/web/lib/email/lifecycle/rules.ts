import type { operatingRows } from '@/lib/db/ovie-operating-rows';
import { isNote, notes } from './purposes';
import type { Content, Purpose } from './templates';

export type PersonStore = Pick<
  typeof operatingRows,
  'get' | 'setIfAbsent' | 'compareAndSet'
>;
const day = 86400000;
export const order = [...notes, 'checkout', 'share'] as const;
export type Activation = Partial<Record<Purpose, number>>;
export interface Facts extends Content {
  userId: string;
  profileId: string;
  entryId: string | null;
  email: string;
  handle: string;
  zone: string | null;
  started: number;
  pageCreated?: number;
  finished?: number;
  published?: number;
  checkout?: number;
  firstFan?: number;
  live: boolean;
  paid: boolean;
  early: boolean;
  more?: number;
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

export type History = Partial<Record<Purpose, number>>;
export function choose(
  f: Facts,
  active: Activation,
  now: number,
  history: History,
  newsOnly = false
) {
  if (f.suppressed) return [];
  const today = local(now, f.zone);
  const age = (t: number) => today.day - local(t, f.zone).day;
  const eligible = (id: Purpose, t?: number) =>
    !!t &&
    t <= now &&
    active[id] !== undefined &&
    t >= active[id] &&
    (isNote(id) ||
      id === 'checkout' ||
      (f.started >= active[id] &&
        (f.pageCreated ?? 0) >= active[id] &&
        (f.published ?? now) >= active[id])) &&
    !history[id];
  const result: Purpose[] = [];
  if (eligible('fan', f.firstFan)) result.push('fan');
  if (newsOnly) return result;
  const published = f.live ? f.published : undefined;
  if (
    published &&
    eligible('week', published) &&
    now - published >= 7 * day &&
    now - published < 8 * day &&
    f.visits > 0
  )
    result.push('week');
  if (f.replied || f.support) return result;
  const prior = order.filter(id => history[id] !== undefined);
  if (
    [...prior, 'confirm' as const].some(
      id => history[id] && age(history[id]) === 0
    )
  )
    return result;
  if (
    !f.live &&
    f.code &&
    f.finished &&
    eligible('confirm', f.finished) &&
    now - f.finished >= 5400000
  )
    return ['confirm' as const, ...result];
  if (now < f.started + 14 * day && prior.length >= 3) return result;
  const welcome = !f.welcomed && !prior.some(isNote);
  const checkout = !f.paid && f.checkout && age(f.checkout) === 1;
  const replacement = f.early && active['founder-checkout'] !== undefined;
  const confirm = history.confirm;
  const code =
    confirm &&
    f.code &&
    !f.live &&
    (!f.more || age(f.more) !== 0) &&
    eligible('founder-code', confirm);
  const page = f.paid ? 'founder-paid' : 'founder-live';
  if (welcome) {
    if (code && now - confirm >= day)
      return ['founder-code' as const, ...result];
    if (checkout && replacement && eligible('founder-checkout', f.checkout)) {
      if (today.minutes >= 570) result.unshift('founder-checkout');
      return result;
    }
    if (published && age(published) === 1 && eligible(page, published)) {
      if (today.minutes >= 570) result.unshift(page);
      return result;
    }
  }
  if (checkout && !replacement && eligible('checkout', f.checkout)) {
    if (today.minutes >= 600) result.unshift('checkout');
    return result;
  }
  if (
    published &&
    age(published) === 3 &&
    today.minutes >= 600 &&
    !f.visits &&
    eligible('share', published)
  )
    result.unshift('share');
  return result;
}
// A single CAS covers both the purpose and the cross-purpose daily cap.
// Keep an ambiguous delivery claimed even after provider idempotency expires.
export async function claim(
  store: PersonStore,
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
  const ok = previous
    ? await store.compareAndSet(key, previous, next)
    : await store.setIfAbsent(key, next);
  if (!ok) return null;
  return async () => {
    const current = (await store.get(key)) as History;
    if (current?.[id] !== now) return;
    const restored = { ...current };
    delete restored[id];
    await store.compareAndSet(key, current, restored);
  };
}

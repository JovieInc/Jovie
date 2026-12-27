import 'server-only';
import { isInternalAccount } from '../accounts/internal-account';
import { runAfterResponse } from '../customer-voice/after-response';
import { captureCriticalError } from '../error-tracking';
import { postgresRecordBackend } from '../ovie/mcp/postgres-backend';
import {
  type Account,
  alertId,
  copy,
  type Entry,
  type Facts,
  heldNight,
  type Kind,
  quiet,
} from './contract';
import { accountFor, pending, stuckCandidates } from './data';
import { push, text } from './delivery';

const ttl = 3650 * 86400;
/**
 * Long enough for the artist to be saved, short enough that the wait plus one
 * 10 second text ends before vercel.json stops the auth route.
 */
export const SIGNUP_WAIT_MS = 12000;
const key = (id: string) => 'founder-alert:' + id;
const production = () => process.env.VERCEL_ENV === 'production';
type Input = {
  kind: Kind;
  eventKey: string;
  account?: Account & { email?: string | null; accountClass?: string | null };
  facts?: Facts;
  occurredAt: Date;
};
function report(id: string, kind: Kind) {
  return captureCriticalError(
    'Founder alert failed',
    new Error('Founder alert failed'),
    { id, kind }
  );
}
function make({ kind, eventKey, account, facts, occurredAt }: Input): Entry {
  return {
    kind,
    id: alertId(kind, eventKey),
    account: account && 'id' in account ? { id: account.id } : account,
    facts,
    occurredAt: occurredAt.toISOString(),
    state: 'queued',
    attempts: 0,
    next: Date.now() + 120000,
    night: heldNight(kind, new Date()),
  };
}
async function eligible(entry: Entry) {
  if (entry.kind === 'test') return copy(entry);
  if (!entry.account) throw new Error('Missing account');
  const user = await accountFor(entry.account);
  if (!user) throw new Error('Account unavailable');
  if (isInternalAccount(user)) return null;
  // Better Auth can adopt an existing app account at first sign-in.
  if (
    entry.kind === 'signup' &&
    user.createdAt.getTime() < Date.parse(entry.occurredAt) - 60000
  )
    return null;
  if (entry.kind === 'stuck') {
    const age = Date.now() - user.createdAt.getTime();
    if (age > 86400000 || Date.now() - Date.parse(entry.occurredAt) > 86400000)
      return null;
    if (entry.facts?.step === 'claim' ? user.claimed : user.paid) return null;
  }
  return copy(entry, user);
}
async function render(entry: Entry) {
  if (!entry.members) return eligible(entry);
  const items = [];
  for (let i = 0; i < entry.members.length; i += 10) {
    const batch = await Promise.all(
      entry.members.slice(i, i + 10).map(eligible)
    );
    for (const item of batch) if (item) items.push(item);
  }
  if (items.length < 2) return items[0] ?? null;
  return copy(
    entry,
    undefined,
    items.map(item => item.headline)
  );
}
async function deliver(entry: Entry) {
  const store = postgresRecordBackend();
  const k = key(entry.id);
  if (entry.attempts >= 6) {
    if (
      await store.compareAndSet(
        k,
        entry,
        { ...entry, state: 'failed', lastError: 'interrupted' },
        ttl
      )
    )
      await report(entry.id, entry.kind);
    return;
  }
  if (entry.members && quiet(new Date())) return;
  const night = heldNight(entry.kind, new Date());
  if (night) {
    await store.compareAndSet(k, entry, { ...entry, night }, ttl);
    return;
  }
  // Reserve before I/O. A dead invocation leaves a recoverable lease.
  const lease = {
    ...entry,
    night: undefined,
    next: Date.now() + 120000,
    attempts: entry.attempts + 1,
  };
  if (!(await store.compareAndSet(k, entry, lease, ttl))) return;
  const attempts = lease.attempts;
  let texts = entry.texts ?? 0;
  let state: Entry['state'] = 'queued';
  let lastError = 'lookup';
  try {
    const alert = await render(entry);
    if (!alert) state = 'suppressed';
    else {
      if (texts < 2) {
        texts++;
        lastError = 'text';
        if (await text(alert).catch(() => false)) state = 'sent';
      }
      if (state === 'queued' && texts >= 2) {
        lastError = 'push';
        if (await push(alert)) state = 'sent';
      }
    }
  } catch {
    // Never persist provider exceptions: they may include the request body.
  }
  if (state === 'queued' && attempts >= 6) state = 'failed';
  const done = {
    ...lease,
    texts,
    state,
    lastError: state === 'queued' || state === 'failed' ? lastError : undefined,
  };
  if (!(await store.compareAndSet(k, lease, done, ttl)))
    throw new Error('Lost alert lease');
  if (state === 'failed') await report(entry.id, entry.kind);
}

async function enqueue(entry: Entry) {
  const store = postgresRecordBackend();
  const cancellation = entry.facts?.cancellation;
  if (cancellation) {
    // Deletion can carry a different period end. Retain the first intent
    // so a crash between the two inserts can be repaired on replay.
    const first =
      'founder-cancel:' + alertId('cancelled', cancellation.subscription);
    if (!(await store.setIfAbsent(first, entry, ttl)) && cancellation.deleted) {
      entry = (await store.get(first)) as Entry;
    }
  }
  if (!(await store.setIfAbsent(key(entry.id), entry, ttl)) || entry.night)
    return;
  if (entry.kind === 'signup')
    await new Promise(resolve => setTimeout(resolve, SIGNUP_WAIT_MS));
  await deliver(entry);
}
export function raiseFounderAlert(input: Input) {
  if (
    !production() ||
    isInternalAccount({
      email: input.account?.email,
      accountClass: input.account?.accountClass,
    })
  )
    return;
  runAfterResponse(async () => {
    try {
      await enqueue(make(input));
    } catch {
      await report(alertId(input.kind, input.eventKey), input.kind);
    }
  });
}

export function checkoutAlert(id: string, opened: boolean) {
  if (!production()) return;
  runAfterResponse(async () => {
    try {
      const store = postgresRecordBackend();
      const signup = (await store.get(
        key(alertId('signup', id))
      )) as Entry | null;
      if (
        !signup ||
        signup.state === 'suppressed' ||
        Date.now() - Date.parse(signup.occurredAt) > 86400000
      )
        return;
      const occurredAt = new Date();
      if (opened)
        await store.setIfAbsent(
          'founder-checkout:' + id,
          {
            kind: 'checkout',
            account: { id },
            occurredAt: occurredAt.toISOString(),
          },
          ttl
        );
      else
        await enqueue(
          make({
            kind: 'stuck',
            eventKey: id + ':start',
            account: { id },
            facts: { step: 'start' },
            occurredAt,
          })
        );
    } catch {
      await report(alertId('stuck', id + ':start'), 'stuck');
    }
  });
}
async function releaseNight() {
  const store = postgresRecordBackend();
  const held = (await pending(true)).filter(e => e.night);
  if (!held.length) return;
  const night = held[0].night;
  const members = held.filter(e => e.night === night);
  if (
    members.length === 1 &&
    !(await store.get(key(alertId('overnight', String(night)))))
  ) {
    await deliver(members[0]);
    return;
  }
  const group = make({
    kind: 'overnight',
    eventKey: String(night),
    occurredAt: new Date(),
  });
  group.members = members;
  // Commit the membership before retiring any individual row. Another
  // invocation can finish retirement after an interrupted run.
  const inserted = await store.setIfAbsent(key(group.id), group, ttl);
  for (let i = 0; i < members.length; i += 10)
    await Promise.all(
      members
        .slice(i, i + 10)
        .map(member =>
          store.compareAndSet(
            key(member.id),
            member,
            { ...member, state: 'grouped' },
            ttl
          )
        )
    );
  if (inserted) await deliver(group);
}
export async function founderAlertsJob() {
  if (!production()) return { skipped: true };
  const now = new Date();
  try {
    await enqueue(make({ kind: 'test', eventKey: 'once', occurredAt: now }));
    if (!quiet(now)) await releaseNight();
    const due = (await pending(false)).filter(
      e => !e.night && e.next <= Date.now()
    );
    await Promise.all(
      due.map(async entry => {
        try {
          await deliver(entry);
        } catch {
          await report(entry.id, entry.kind);
        }
      })
    );
    const candidates = await stuckCandidates();
    await Promise.all(
      candidates.map(async ({ id, step, at }) => {
        const eventKey = id + ':' + step;
        try {
          await enqueue(
            make({
              kind: 'stuck',
              eventKey,
              account: { id },
              facts: { step },
              occurredAt: new Date(at),
            })
          );
        } catch {
          await report(alertId('stuck', eventKey), 'stuck');
        }
      })
    );
    return { skipped: false };
  } catch {
    await report(alertId('test', 'cron'), 'test');
    return { failed: true };
  }
}

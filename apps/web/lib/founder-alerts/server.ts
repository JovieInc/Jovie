import 'server-only';
import { isInternalAccount } from '../accounts/internal-account';
import { runAfterResponse } from '../customer-voice/after-response';
import { operatingRows as store } from '../db/ovie-operating-rows';
import { captureCriticalError, captureWarning } from '../error-tracking';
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
import {
  accountFor,
  closedAccountIsInternal,
  pending,
  stuckCandidates,
} from './data';
import { email, push, text } from './delivery';
import { founderAlertMayText } from './sms-policy';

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
function report(id: string, kind: Kind, why?: string) {
  return captureCriticalError(
    'Founder alert failed',
    new Error('Founder alert failed'),
    { id, kind, ...(why && { why }) }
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
/** Nobody to name must never mean nobody is told: the event still happened. */
async function unnamed(entry: Entry) {
  if (entry.kind === 'stuck') return null;
  const internal =
    entry.account &&
    (await closedAccountIsInternal(entry.account).catch(() => false));
  return internal ? null : copy(entry, { missing: true });
}
async function eligible(entry: Entry, attempts: number) {
  if (entry.kind === 'test') return copy(entry);
  if (!entry.account) return unnamed(entry);
  let user: Awaited<ReturnType<typeof accountFor>>;
  try {
    user = await accountFor(entry.account);
  } catch (error) {
    if (attempts < 6) throw error;
    user = null;
  }
  if (!user) {
    // The first try can beat the save of a new account or its Stripe link.
    if (attempts < 2) throw new Error('Account unavailable');
    return unnamed(entry);
  }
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
async function render(entry: Entry, attempts: number) {
  if (!entry.members) return eligible(entry, attempts);
  const items = [];
  for (let i = 0; i < entry.members.length; i += 10) {
    const batch = await Promise.all(
      entry.members.slice(i, i + 10).map(member => eligible(member, attempts))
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
  const k = key(entry.id);
  if (entry.attempts >= 6) {
    if (
      await store.compareAndSet(k, entry, {
        ...entry,
        state: 'failed',
        lastError: 'interrupted',
      })
    )
      await report(entry.id, entry.kind);
    return;
  }
  if (entry.members && quiet(new Date())) return;
  const night = heldNight(entry.kind, new Date());
  if (night) {
    await store.compareAndSet(k, entry, { ...entry, night });
    return;
  }
  // Reserve before I/O. A dead invocation leaves a recoverable lease.
  const lease = {
    ...entry,
    night: undefined,
    next: Date.now() + 120000,
    attempts: entry.attempts + 1,
  };
  if (!(await store.compareAndSet(k, entry, lease))) return;
  const attempts = lease.attempts;
  let texts = entry.texts ?? 0;
  let state: Entry['state'] = 'queued';
  let lastError = 'lookup';
  let by = '';
  const why: string[] = [];
  try {
    const alert = await render(entry, attempts);
    if (!alert) state = 'suppressed';
    else {
      const send = async (name: string, channel: typeof text) => {
        const result = await channel(alert);
        if (result.sent) {
          state = 'sent';
          by = name;
        } else if (result.why) why.push(result.why);
        return result;
      };
      const mayText = founderAlertMayText(
        entry.kind,
        { headline: alert.headline, lines: alert.lines },
        entry.facts
      );
      let backup = texts >= 2 || !mayText;
      if (!backup) {
        texts++;
        // A refusal is final for this alert. No answer gets one more try.
        const { refused } = await send('text', next => text(next, entry.facts));
        backup = Boolean(refused) || texts >= 2;
      }
      if (by !== 'text' && backup) {
        await send('push', push);
        if (by !== 'push') await send('email', email);
      }
      lastError = why.join('; ');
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
  if (!(await store.compareAndSet(k, lease, done)))
    throw new Error('Lost alert lease');
  if (state === 'failed') await report(entry.id, entry.kind, lastError);
  // Tim got it, but a channel is broken: say which one and why.
  else if (by && why.length)
    await captureWarning(
      'Founder alert needed a backup',
      new Error('Founder alert needed a backup'),
      { kind: entry.kind, by, why: why.join('; ') }
    );
}

async function enqueue(entry: Entry) {
  const cancellation = entry.facts?.cancellation;
  if (cancellation) {
    // Deletion can carry a different period end. Retain the first intent
    // so a crash between the two inserts can be repaired on replay.
    const first =
      'founder-cancel:' + alertId('cancelled', cancellation.subscription);
    if (!(await store.setIfAbsent(first, entry)) && cancellation.deleted) {
      entry = (await store.get(first)) as Entry;
    }
  }
  if (!(await store.setIfAbsent(key(entry.id), entry)) || entry.night) return;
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
        await store.setIfAbsent('founder-checkout:' + id, {
          kind: 'checkout',
          account: { id },
          occurredAt: occurredAt.toISOString(),
        });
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
  const founderSmsUrgent = members.find(
    member => member.facts?.founderSmsUrgent
  )?.facts?.founderSmsUrgent;
  const group = make({
    kind: 'overnight',
    eventKey: String(night),
    occurredAt: new Date(),
    facts: {
      overnightMemberKinds: members.map(member => member.kind),
      ...(founderSmsUrgent ? { founderSmsUrgent } : {}),
    },
  });
  group.members = members;
  // Commit the membership before retiring any individual row. Another
  // invocation can finish retirement after an interrupted run.
  const inserted = await store.setIfAbsent(key(group.id), group);
  for (let i = 0; i < members.length; i += 10)
    await Promise.all(
      members.slice(i, i + 10).map(member =>
        store.compareAndSet(key(member.id), member, {
          ...member,
          state: 'grouped',
        })
      )
    );
  if (inserted) await deliver(group);
}
export async function founderAlertsJob() {
  if (!production()) return { skipped: true };
  const now = new Date();
  try {
    await enqueue(
      make({ kind: 'test', eventKey: 'email-backup', occurredAt: now })
    );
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

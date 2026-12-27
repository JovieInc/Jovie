import { reviewedNote } from '@/lib/founder-welcome/note';
import { summerCardId } from '@/lib/ovie/summer-card-digest';
import {
  fileSummerCard,
  getSummerCard,
} from '@/lib/ovie/summer-card-filing.server';
import 'server-only';
import { markFounderWelcomeSent } from '@/lib/founder-welcome/marker.server';
import { postgresRecordBackend } from '@/lib/ovie/mcp/postgres-backend';
import { buildUnsubscribeUrl } from '@/lib/recovery/email';
import { sendStreamEmail } from '../gateway';
import { activation, founderMode } from './activation';
import {
  beforeTwentyPayments,
  candidates,
  checkoutPrefix,
  loadFacts,
} from './facts.server';
import { choose, type Facts, type History } from './rules';
import { deliver } from './runner';

export async function checkoutOpened(
  userId: string,
  at: number,
  offer?: { amount: number; currency: string; interval: string } | null
) {
  const active = activation();
  const since = Math.min(
    active.checkout ?? Infinity,
    active['founder-checkout'] ?? Infinity
  );
  if (since === undefined || !(at >= since)) return;
  const price =
    offer?.interval === 'month'
      ? new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: offer.currency,
          minimumFractionDigits: 0,
        }).format(offer.amount / 100)
      : undefined;
  await postgresRecordBackend().setIfAbsent(
    checkoutPrefix + userId,
    { at, price },
    86400 * 3
  );
}

async function mark(f: Facts, now: Date) {
  return markFounderWelcomeSent(f.entryId ?? { userId: f.userId }, now);
}

async function processOwner(
  target: { userId: string } | { profileId: string }
) {
  const active = activation();
  if ('userId' in target) delete active.fan;
  const load = async () =>
    loadFacts(
      target,
      new Date(),
      active['founder-checkout'] !== undefined && (await beforeTwentyPayments())
    );
  const initial = await load();
  if (!initial) return 0;
  const store = postgresRecordBackend();
  const previous = (await store.get(
    'lifecycle:person:' + initial.userId
  )) as History | null;
  const ids = choose(
    initial,
    active,
    Date.now(),
    previous ?? {},
    'profileId' in target
  );
  let sent = 0;
  for (const id of ids) {
    if (
      await deliver(
        {
          store,
          load,
          now: () => new Date(),
          send: sendStreamEmail,
          unsubscribe: buildUnsubscribeUrl,
          mark,
          review: (id, f) =>
            reviewedNote(id, f, founderMode, {
              read: key => getSummerCard(summerCardId(key)),
              file: async input => {
                await fileSummerCard(input, new Date());
              },
            }),
        },
        active,
        initial,
        id
      )
    )
      sent++;
  }
  return sent;
}

export async function confirmedFan(profileId: string) {
  return processOwner({ profileId });
}

export async function lifecycleJob() {
  const rows = await candidates(new Date());
  let sent = 0;
  const failures: unknown[] = [];
  for (const row of rows) {
    try {
      sent += await processOwner(row);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length)
    throw new AggregateError(failures, 'Lifecycle processing failed');
  return { sent };
}

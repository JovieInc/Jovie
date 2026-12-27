import 'server-only';

import { operatingRows } from '@/lib/db/ovie-operating-rows';
import { markFounderWelcomeSent } from '@/lib/founder-welcome/marker.server';
import { buildUnsubscribeUrl } from '@/lib/recovery/email';
import { sendStreamEmail } from '../gateway';
import { activation } from './activation';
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
  if (!(at >= since)) return;
  const price =
    offer?.interval === 'month'
      ? new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: offer.currency,
          minimumFractionDigits: 0,
        }).format(offer.amount / 100)
      : undefined;
  await operatingRows.setIfAbsent(checkoutPrefix + userId, { at, price });
}

async function mark(f: Facts, now: Date) {
  return markFounderWelcomeSent(f.entryId ?? { userId: f.userId }, now);
}

export async function processOwner(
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
  const store = operatingRows;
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
          founder: async () => {
            const { founderNoteDeps } = await import(
              '@/lib/founder-welcome/server'
            );
            return founderNoteDeps();
          },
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

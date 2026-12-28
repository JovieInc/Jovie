import 'server-only';

import { operatingRows } from '@/lib/db/ovie-operating-rows';
import { markFounderWelcomeSent } from '@/lib/founder-welcome/marker.server';
import { buildUnsubscribeUrl } from '@/lib/recovery/email';
import { sendStreamEmail } from '../gateway';
import { openRelease, releaseStart } from '../release-start';
import { activation } from './activation';
import {
  beforeTwentyPayments,
  candidates,
  checkoutPrefix,
  loadFacts,
} from './facts.server';
import { choose, type History } from './rules';
import { type Dependencies, deliver } from './runner';

export async function checkoutOpened(
  userId: string,
  at: number,
  offer?: { amount: number; currency: string; interval: string } | null
) {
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

export async function processOwner(
  target: { userId: string } | { profileId: string }
) {
  const active = activation(Date.now(), await releaseStart());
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
  const deps: Dependencies = {
    store,
    load,
    now: () => new Date(),
    send: sendStreamEmail,
    unsubscribe: buildUnsubscribeUrl,
    mark: (f, now) =>
      markFounderWelcomeSent(f.entryId ?? { userId: f.userId }, now),
    founder: async () =>
      (await import('@/lib/founder-welcome/server')).founderNoteDeps(),
  };
  let sent = 0;
  for (const id of ids) {
    if (await deliver(deps, active, initial, id)) sent++;
  }
  return sent;
}

export async function lifecycleJob() {
  await openRelease();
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

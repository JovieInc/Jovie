import { createFounderWelcomeLedger } from '@/lib/founder-welcome/ledger';
import type { RecordBackend } from '@/lib/ovie/mcp/store';
import type { sendStreamEmail } from '../gateway';
import { gates } from './activation';
import { message } from './message';
import { isNote, type Note } from './purposes';
import {
  type Activation,
  choose,
  claim,
  type Facts,
  type History,
} from './rules';
import type { Purpose } from './templates';

export interface Dependencies {
  store: RecordBackend;
  load: () => Promise<Facts | null>;
  now: () => Date;
  send: typeof sendStreamEmail;
  unsubscribe: (email: string) => string | null;
  review: (id: Note, f: Facts) => Promise<string | null>;
  mark: (f: Facts, now: Date) => Promise<void>;
}
export async function deliver(
  deps: Dependencies,
  active: Activation,
  initial: Facts,
  id: Purpose
) {
  const now = deps.now();
  const ledger = createFounderWelcomeLedger(deps.store);
  const entry = initial.entryId ?? initial.userId;
  const release = await claim(deps.store, initial, id, active, +now);
  if (!release) return false;
  if (isNote(id) && !(await ledger.reserve(entry, now))) {
    await release();
    return false;
  }
  const cancel = async () => {
    if (isNote(id)) await ledger.release(entry, now);
    await release();
    return false;
  };
  const fresh = await deps.load();
  const time = deps.now();
  if (
    !fresh ||
    fresh.userId !== initial.userId ||
    fresh.profileId !== initial.profileId ||
    fresh.email !== initial.email ||
    fresh.entryId !== initial.entryId
  )
    return cancel();
  const history = {
    ...((await deps.store.get('lifecycle:person:' + fresh.userId)) as History),
  };
  delete history[id];
  const allowed = choose(fresh, active, +time, history);
  if (
    !allowed.includes(id) ||
    (id !== 'fan' && id !== 'week' && allowed[0] !== id)
  )
    return cancel();
  const text = isNote(id) ? await deps.review(id, fresh) : undefined;
  if (
    text === null ||
    (isNote(id) && (!text?.trim() || /\[LINE\]/iu.test(text)))
  )
    return cancel();
  const url = deps.unsubscribe(fresh.email);
  if (!url) return cancel();
  const result = await deps.send({
    ...message(id, fresh, text, url, gates[id]?.cardId),
    idempotencyKey: 'lifecycle:' + fresh.userId + ':' + id,
  });
  if (result.status === 'skipped' || result.status === 'rejected')
    return cancel();
  if (result.status !== 'sent')
    throw new Error('Unknown lifecycle delivery outcome');
  if (isNote(id)) {
    await ledger.markSent(entry, time);
    await deps.mark(fresh, time);
  }
  return true;
}

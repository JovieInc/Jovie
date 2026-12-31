// Bounded model of signed, ordinary billing events in
// apps/web/app/api/stripe/webhooks/route.ts. There is no reconciliation,
// late completion after timeout, signature validation or Stripe traffic here.
// The submitted test is data. No source, SQL or commands are ever evaluated.
const actions = new Set(['start', 'finish', 'ok', 'fail', 'timeout']);
const leaseSeconds = 300;
const handlerTimeout = 25;
const faults = [
  'repeat-completed',
  'ack-active',
  'drop-retry',
  'unlock-timeout',
  'never-expire',
  'shared-key',
];

function parseTrace(text) {
  if (text.length > 4096) return null;
  let steps;
  try {
    steps = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(steps) || !steps.length || steps.length > 32) return null;
  for (const row of steps) {
    if (!Array.isArray(row) || row.length !== 6) return null;
    const [time, id, action] = row;
    if (
      !Number.isSafeInteger(time) ||
      time < 0 ||
      time > 86400 ||
      typeof id !== 'string' ||
      !/^[a-z0-9_-]{1,32}$/i.test(id) ||
      !actions.has(action)
    )
      return null;
  }
  return steps;
}

// One row per arrival or completion. Counts are per event. A pending
// request can overlap another arrival, but must be finished explicitly.
function replay(steps, fault) {
  const ledger = new Map();
  let now = 0;
  for (const [time, id, action, status, calls, commits] of steps) {
    if (time < now) return false;
    now = time;
    const key = fault === 'shared-key' ? '*' : id;
    const event = ledger.get(key) ?? { calls: 0, commits: 0, state: 'ready' };
    ledger.set(key, event);
    const leased =
      event.state === 'timed-out' &&
      (time <= event.start + leaseSeconds || fault === 'never-expire');
    let actual;
    if (action === 'finish') {
      if (event.state !== 'active' || time >= event.start + handlerTimeout)
        return false;
      event.state = 'done';
      event.commits++;
      actual = 200;
    } else if (event.state === 'done' && fault !== 'repeat-completed') {
      actual = 200;
    } else if (event.state === 'active' || leased) {
      actual = event.state === 'active' && fault === 'ack-active' ? 200 : 503;
    } else {
      event.calls++;
      event.start = time;
      if (action === 'start') {
        event.state = 'active';
        actual = null;
      } else if (action === 'ok') {
        event.state = 'done';
        event.commits++;
        actual = 200;
      } else {
        actual = 500;
        if (action === 'fail') {
          event.state = fault === 'drop-retry' ? 'done' : 'ready';
        } else {
          now += handlerTimeout;
          event.state = fault === 'unlock-timeout' ? 'ready' : 'timed-out';
        }
      }
    }
    if (actual !== status || event.calls !== calls || event.commits !== commits)
      return false;
  }
  return [...ledger.values()].every(event => event.state !== 'active');
}

// A passing test must agree with the contract and detect each broken implementation.
export function checkDelivery(text) {
  const steps = parseTrace(text);
  if (!steps) return { ok: false, reason: 'invalid-trace' };
  if (!replay(steps)) return { ok: false, reason: 'contract-mismatch' };
  const missed = faults.filter(fault => replay(steps, fault));
  return { ok: missed.length === 0, missed };
}

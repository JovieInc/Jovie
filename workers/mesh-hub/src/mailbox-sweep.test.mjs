import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sqlite } from './core.test.mjs';
import { LIMITS, MailboxStore, sha256Hex } from './core.ts';
import {
  flushDeadLetters,
  MailboxSweepStore,
  noticeTtlMs,
  recordDeadLetter,
} from './mailbox-sweep.ts';

const START = 1_000;
const HOUR = 3_600_000;
const CONFIG = { kind: 'claude', fallback: 'summer', deadAfterMs: HOUR };

async function enqueue(store, id, kind, body = id, refs = []) {
  const envelope = {
    id,
    kind,
    from: 'mesh-hub',
    to: CONFIG.kind,
    correlationId: id,
    acceptedAt: START,
    sentAt: null,
    inReplyTo: null,
    body,
    refs,
    sha256: await sha256Hex(body),
  };
  assert.equal(store.enqueue(envelope).ok, true);
  return envelope;
}

test('TTL migrates existing mailboxes, redacts expired notices and preserves direct and relay mail', async () => {
  const sql = sqlite();
  const original = new MailboxStore(sql);
  const event = await enqueue(original, 'event', 'event');
  await enqueue(original, 'probe', 'probe');
  await enqueue(original, 'wrapper', 'undeliverable');
  await enqueue(original, 'direct', 'message');
  await enqueue(original, 'body-relay', 'event', 'Quoted TIM-RELAY');
  await enqueue(original, 'ref-relay', 'event', 'notice', ['TIM-RELAY']);
  const store = new MailboxSweepStore(sql);
  const ttl = noticeTtlMs(undefined);
  assert.equal(store.expireNotices(START + ttl - 1, ttl), 0);
  assert.equal(store.expireNotices(START + ttl, ttl), 3);
  assert.deepEqual(
    sql
      .exec(
        'SELECT id FROM messages WHERE ack_reason = ? ORDER BY seq',
        'expired'
      )
      .toArray()
      .map(row => row.id),
    ['event', 'probe', 'wrapper']
  );
  assert.equal(store.unackedCount(), 3);
  assert.deepEqual(store.enqueue(event), { ok: true, seq: 1, replay: true });
  assert.equal(
    sql.exec('SELECT body FROM messages WHERE seq = 1').toArray()[0].body,
    null
  );
  assert.equal(new MailboxSweepStore(sql).expireNotices(START + ttl, ttl), 0);
});

test('TTL bounds overrides and keeps the sweep active for an unhandled probe', async () => {
  const store = new MailboxSweepStore(sqlite());
  assert.equal(noticeTtlMs('invalid'), 6 * HOUR);
  assert.equal(noticeTtlMs('1'), 60_000);
  assert.equal(noticeTtlMs('999999999'), 7 * 24 * HOUR);
  await enqueue(store, 'probe', 'probe');
  assert.equal(store.unackedCount(), 0);
  assert.equal(store.hasUnhandled(), true);
  store.expireNotices(START + HOUR, HOUR);
  assert.equal(store.hasUnhandled(), false);
});

function receiver() {
  const events = [];
  const attempts = [];
  const mailbox = {
    count: 0,
    fail: false,
    unacked: async () => mailbox.count,
    enqueue: async wrapper => {
      attempts.push(wrapper);
      if (mailbox.fail) throw new Error('transport');
      return { ok: true };
    },
  };
  const registry = {
    recordEvent: async (type, kind, detail) =>
      events.push({ type, kind, detail }),
  };
  const namespace = stub => ({ idFromName: name => name, get: () => stub });
  return {
    attempts,
    events,
    mailbox,
    env: { MAILBOX: namespace(mailbox), REGISTRY: namespace(registry) },
  };
}

test('dead-letter delivery retries an identical coalesced summary and keeps source mail', async () => {
  const store = new MailboxSweepStore(sqlite());
  const { env, mailbox, attempts, events } = receiver();
  await enqueue(store, 'first', 'message');
  await enqueue(store, 'second', 'message');
  const now = START + HOUR;
  for (const dead of store.sweepDead(now, HOUR)) {
    await recordDeadLetter(env, store, CONFIG, dead, now);
  }
  await flushDeadLetters(env, store, CONFIG, now + HOUR - 1);
  assert.equal(attempts.length, 0);
  mailbox.fail = true;
  await assert.rejects(
    flushDeadLetters(env, store, CONFIG, now + HOUR),
    /transport/
  );
  mailbox.fail = false;
  await flushDeadLetters(env, store, CONFIG, now + HOUR + 1);
  await flushDeadLetters(env, store, CONFIG, now + HOUR + 2);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].id, attempts[1].id);
  assert.equal(attempts[0].sha256, attempts[1].sha256);
  const { count, firstSeq, lastSeq } = JSON.parse(attempts[1].body);
  assert.deepEqual(
    { count, firstSeq, lastSeq },
    { count: 2, firstSeq: 1, lastSeq: 2 }
  );
  assert.equal(store.unackedCount(), 2);
  assert.deepEqual(
    events.map(event => event.type),
    ['message.dead', 'message.dead']
  );
  assert.equal(store.deadLetters(CONFIG.fallback), null);
});

test('a fallback at 90 percent capacity records one suppression and receives no summary', async () => {
  const store = new MailboxSweepStore(sqlite());
  const { env, mailbox, attempts, events } = receiver();
  store.addDeadLetter(CONFIG.fallback, 1, START);
  mailbox.count = Math.ceil(0.9 * LIMITS.unackedPerMailbox);
  await flushDeadLetters(env, store, CONFIG, START + HOUR);
  await flushDeadLetters(env, store, CONFIG, START + HOUR + 1);
  assert.equal(attempts.length, 0);
  assert.deepEqual(
    events.map(event => event.type),
    ['dlq.suppressed']
  );
  assert.equal(events[0].detail.count, 1);
});

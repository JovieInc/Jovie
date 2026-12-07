import {
  type Delivered,
  type Envelope,
  LIMITS,
  MailboxStore,
  type Sql,
  sha256Hex,
} from './core.ts';
import type { Env } from './env.ts';
import type { MailboxConfig } from './mailbox.ts';

const NOTICE_TTL_MS = 6 * 3_600_000;
const DEAD_LETTER_WINDOW_MS = 3_600_000;
const FALLBACK_LIMIT = Math.ceil(0.9 * LIMITS.unackedPerMailbox);
const TIM_RELAY = 'TIM-RELAY';

type DeadLetters = {
  openedAt: number;
  count: number;
  firstSeq: number;
  lastSeq: number;
};

export function noticeTtlMs(value: string | undefined): number {
  const ms = Number(value);
  return Number.isFinite(ms) && ms > 0
    ? Math.min(Math.max(ms, 60_000), 7 * 86_400_000)
    : NOTICE_TTL_MS;
}

export class MailboxSweepStore extends MailboxStore {
  constructor(sql: Sql) {
    super(sql);
    const columns = sql.exec("SELECT name FROM pragma_table_info('messages')");
    if (!columns.toArray().some(column => column.name === 'ack_reason')) {
      sql.exec('ALTER TABLE messages ADD COLUMN ack_reason TEXT');
    }
  }

  /** Acknowledge old machine envelopes and keep the ID and digest for replays. */
  expireNotices(now: number, ttlMs: number): number {
    return this.sql
      .exec(
        `UPDATE messages SET acked_at = ?, ack_reason = 'expired', body = NULL, refs = '[]'
         WHERE seq IN (
           SELECT seq FROM messages
           WHERE acked_at IS NULL AND accepted_at <= ?
             AND kind IN ('event', 'probe', 'undeliverable')
             AND instr(COALESCE(body, ''), ?) = 0 AND instr(refs, ?) = 0
           ORDER BY seq LIMIT 500
         ) RETURNING seq`,
        now,
        now - ttlMs,
        TIM_RELAY,
        TIM_RELAY
      )
      .toArray().length;
  }

  hasUnhandled(): boolean {
    return (
      this.sql
        .exec('SELECT seq FROM messages WHERE acked_at IS NULL LIMIT 1')
        .toArray().length > 0
    );
  }

  deadLetters(fallback: string | null): DeadLetters | null {
    if (!fallback) return null;
    const raw = this.getMeta(`deadLetters:${fallback}`);
    return raw ? (JSON.parse(raw) as DeadLetters) : null;
  }

  addDeadLetter(fallback: string, seq: number, now: number): void {
    const pending = this.deadLetters(fallback);
    const summary = pending
      ? {
          openedAt: pending.openedAt,
          count: pending.count + 1,
          firstSeq: Math.min(pending.firstSeq, seq),
          lastSeq: Math.max(pending.lastSeq, seq),
        }
      : { openedAt: now, count: 1, firstSeq: seq, lastSeq: seq };
    this.setMeta(`deadLetters:${fallback}`, JSON.stringify(summary));
  }

  clearDeadLetters(fallback: string): void {
    this.setMeta(`deadLetters:${fallback}`, null);
  }
}

export async function recordDeadLetter(
  env: Env,
  store: MailboxSweepStore,
  config: MailboxConfig,
  dead: Delivered,
  now: number
): Promise<void> {
  const fallback = config.fallback === config.kind ? null : config.fallback;
  const registry = env.REGISTRY.get(env.REGISTRY.idFromName('registry'));
  await registry.recordEvent('message.dead', config.kind, {
    id: dead.id,
    from: dead.from,
    fallback,
  });
  if (fallback) store.addDeadLetter(fallback, dead.seq, now);
}

/** Flush before recording the next batch so a retry keeps the same body and ID. */
export async function flushDeadLetters(
  env: Env,
  store: MailboxSweepStore,
  config: MailboxConfig,
  now: number
): Promise<void> {
  const { fallback, kind } = config;
  if (!fallback || fallback === kind) return;
  const summary = store.deadLetters(fallback);
  if (!summary || now - summary.openedAt < DEAD_LETTER_WINDOW_MS) return;

  const mailbox = env.MAILBOX.get(env.MAILBOX.idFromName(fallback));
  const unacked = await mailbox.unacked();
  if (unacked < FALLBACK_LIMIT) {
    const body = JSON.stringify({
      schema: 'jovie.mesh-undeliverable/v1',
      summary: true,
      originalTo: kind,
      ...summary,
      note: 'The original messages remain available in the source mailbox.',
    });
    const correlationId = `dlq-sum:${kind}:${summary.openedAt}`;
    const wrapper: Envelope = {
      id: `mesh-hub:${correlationId}`,
      from: 'mesh-hub',
      to: fallback,
      correlationId,
      sha256: await sha256Hex(body),
      body,
      refs: [],
      inReplyTo: null,
      sentAt: null,
      acceptedAt: now,
      kind: 'undeliverable',
    };
    const result = await mailbox.enqueue(wrapper);
    if (result.ok) {
      store.clearDeadLetters(fallback);
      return;
    }
    if (result.code !== 'mailbox_full') {
      throw new Error(`dead-letter summary enqueue failed: ${result.code}`);
    }
  }
  const registry = env.REGISTRY.get(env.REGISTRY.idFromName('registry'));
  await registry.recordEvent('dlq.suppressed', kind, {
    fallback,
    unacked,
    ...summary,
  });
  store.clearDeadLetters(fallback);
}

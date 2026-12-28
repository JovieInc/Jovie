import { classify } from './captain-watchdog.mts';

export type Activity = {
  session: string;
  at: number;
  kind: 'command' | 'file_read' | 'commit' | 'work_reply' | 'stop' | 'notice';
  code?: string;
  message?: string;
};

type Handover = {
  session: string;
  handedAt: number;
  attempt: 1 | 2;
};

export function decideStart(
  handover: Handover,
  now: number,
  activity: Activity[] | null,
  handled: ReadonlySet<string>
) {
  const { session, handedAt, attempt } = handover;
  const dueAt = handedAt + 5 * 60_000;
  if (!session || !Number.isFinite(dueAt) || !Number.isFinite(now))
    throw new Error('Invalid handover checkpoint');
  if (handled.has(session)) return { action: 'handled' } as const;
  if (now < dueAt) return { action: 'wait', dueAt } as const;
  if (!activity) return { action: 'unverified' } as const;

  let blocked = false;
  for (const event of activity) {
    if (event.session !== session) continue;
    if (!Number.isFinite(event.at)) return { action: 'unverified' } as const;
    if (event.at < handedAt || event.at > now) continue;
    if (['command', 'file_read', 'commit'].includes(event.kind))
      return { action: 'started' } as const;
    const message = event.message?.trim() ?? '';
    if (classify({ code: event.code ?? '', message }) === 'gateway_402')
      blocked = true;
    else if (event.kind === 'work_reply' && message)
      return { action: 'started' } as const;
  }

  const reason = blocked
    ? 'Capy stopped for credits or cloud machine time before work started.'
    : 'No work activity five minutes after handover.';
  return attempt === 1
    ? ({
        action: 'return_to_todo',
        comment: reason,
        retry: 'gem',
        session,
      } as const)
    : ({ action: 'failed', alert: reason, session } as const);
}

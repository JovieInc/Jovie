export interface Attempt {
  requestId: string;
  requestedAt: number;
  deliveredAt?: number;
  reportedAt?: number;
  delayedAt?: number;
  bouncedAt?: number;
  failed?: boolean;
  accountId?: string;
  accountAlertedAt?: number;
}

interface ProviderEvent {
  type: string;
  created_at: string;
  data: { tags?: Record<string, string>; email_id: string; subject?: string };
}

// Only call after Svix verification. Never retain the body, subject,
// recipient, SMTP diagnostic or any other tag.
export function otpReceipt({ data, created_at }: ProviderEvent) {
  if (
    data.tags?.purpose !== 'auth-otp' &&
    data.subject !== 'Your Jovie sign-in code'
  )
    return null;
  const requestId = data.tags?.otp_request;
  const at = Date.parse(created_at);
  return {
    requestId:
      requestId && /^[a-f0-9-]{36}$/.test(requestId) ? requestId : null,
    at: Number.isFinite(at) ? at : null,
    messageId: data.email_id,
  };
}

export const DEADLINE_MS = 120_000;
/** Oldest outstanding failed attempt per account in the delivery window. */
export function stuckSignInAttempts(rows: Attempt[], now: number): Attempt[] {
  const active = new Map<string, { attempt: Attempt; alerted: boolean }>();
  const chronological = [...rows].sort(
    (a, b) =>
      a.requestedAt - b.requestedAt || a.requestId.localeCompare(b.requestId)
  );
  for (const row of chronological) {
    if (!row.accountId) continue;
    if (row.deliveredAt && row.deliveredAt >= row.requestedAt) {
      active.delete(row.accountId);
      continue;
    }
    const incident = active.get(row.accountId);
    if (incident) {
      incident.alerted ||= Boolean(row.accountAlertedAt);
      continue;
    }
    if (
      row.failed ||
      row.bouncedAt ||
      row.delayedAt ||
      now >= row.requestedAt + DEADLINE_MS
    ) {
      active.set(row.accountId, {
        attempt: row,
        alerted: Boolean(row.accountAlertedAt),
      });
    }
  }
  return [...active.values()]
    .filter(incident => !incident.alerted)
    .map(incident => incident.attempt);
}

export function deliverySummary(rows: Attempt[], now: number) {
  const result = {
    requests: rows.length,
    delivered: 0,
    bounced: 0,
    delayed: 0,
    missing: 0,
    pending: 0,
    failed: 0,
    maxDeliveryMs: 0,
    latest: 'none' as 'none' | 'failed' | 'delivered',
  };
  let last = -1;
  for (const row of rows) {
    const { requestedAt, deliveredAt, reportedAt } = row;
    const deadline = requestedAt + DEADLINE_MS;
    if (row.delayedAt) result.delayed++;
    if (row.bouncedAt) result.bounced++;
    const delivered = !!(
      deliveredAt &&
      reportedAt &&
      !row.bouncedAt &&
      !row.failed &&
      deliveredAt >= requestedAt &&
      deliveredAt <= deadline &&
      reportedAt <= deadline
    );
    if (delivered && deliveredAt) {
      result.delivered++;
      result.maxDeliveryMs = Math.max(
        result.maxDeliveryMs,
        deliveredAt - requestedAt
      );
    } else if (
      !row.failed &&
      !row.bouncedAt &&
      !deliveredAt &&
      now < deadline
    ) {
      result.pending++;
      continue;
    } else {
      result.failed++;
      if (!row.failed && !row.bouncedAt && !deliveredAt) result.missing++;
    }
    // A report for an earlier request can never close a newer failure.
    if (requestedAt > last || (!delivered && requestedAt === last)) {
      last = requestedAt;
      result.latest = delivered ? 'delivered' : 'failed';
    }
  }
  return result;
}

export async function reconcileRepair(
  summary: ReturnType<typeof deliverySummary>,
  issue: (action: 'read' | 'open' | 'closed') => Promise<string>
) {
  if (summary.latest === 'none') return 'unchanged';
  const status = await issue('read');
  if (summary.latest === 'failed' && status !== 'open') return issue('open');
  if (summary.latest === 'delivered' && status === 'open')
    return issue('closed');
  return status;
}

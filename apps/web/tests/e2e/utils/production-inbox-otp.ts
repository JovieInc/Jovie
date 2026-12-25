// Read actual inbound MIME content through Resend. The browser never
// receives the API key and there is no verification-table fallback.
export interface InboxOtpConfig {
  readonly token: string;
}
export interface InboxOtp {
  readonly otp: string;
  readonly deliveryMs: number;
}
export function resolveInboxOtpConfig(
  environment: Readonly<Record<string, string | undefined>>
): InboxOtpConfig {
  const token = environment.RESEND_RECEIVING_API_KEY?.trim();
  if (!token) throw new Error('Receiving is not configured');
  return { token };
}

/**
 * The signed-in account is the leased address and was created after the code
 * was requested, so the emailed code signed up a new user, not a returning one.
 */
export function assertNewAccount(
  session: unknown,
  expected: { readonly email: string; readonly requestedAtMs: number }
): void {
  const user = (
    session as { user?: { email?: unknown; createdAt?: unknown } } | null
  )?.user;
  if (user?.email !== expected.email) {
    throw new Error('The signed-in account is not the leased address.');
  }
  const createdAtMs = Date.parse(String(user.createdAt));
  if (!(createdAtMs >= expected.requestedAtMs)) {
    throw new Error('The account existed before the code was requested.');
  }
}

interface Received {
  id: string;
  from: string;
  to: string[];
  received_for: string[];
  created_at: string;
  headers: Record<string, string>;
  authentication?: { dmarc: string; dkim: string };
  text?: string;
  html?: string;
}

function readBody(
  mail: Received,
  email: string,
  since: number,
  now: number
): InboxOtp {
  const issued = Date.parse(mail.headers.date);
  const received = Date.parse(mail.created_at);
  const sender = 'notifications@send.jov.ie';
  if (
    !(mail.from === sender || mail.from === `Jovie <${sender}>`) ||
    mail.to?.length !== 1 ||
    mail.to[0] !== email ||
    mail.received_for?.length !== 1 ||
    mail.received_for[0] !== email ||
    mail.authentication?.dmarc !== 'pass' ||
    mail.authentication.dkim !== 'pass' ||
    !(
      issued >= Math.floor(since / 1000) * 1000 &&
      issued <= received + 30000 &&
      received >= since &&
      received <= now
    )
  ) {
    throw new Error('Untrusted or stale delivery');
  }
  const codes = new Set<string>();
  for (const part of [mail.text, mail.html]) {
    if (!part) continue;
    const content = part.replace(/<[^>]*>/g, ' ');
    for (const match of content.matchAll(
      /verification code[^\d]{0,80}(\d{6})(?!\d)/gi
    ))
      codes.add(match[1]);
  }
  if (codes.size !== 1) throw new Error('Missing or ambiguous code');
  return { otp: [...codes][0], deliveryMs: received - since };
}

// watcher: trigger=one leased production signup on a release or the existing clock
// calls/day=at most 41 per run, bounded by release count, cost=0 within plan
// stop=first matching receipt or 120s breaker=fail on any provider error
export async function waitForInboxOtp({
  config,
  email,
  requestedAtMs,
  timeoutMs = 120_000,
  pollIntervalMs = 3_000,
  fetchImpl = fetch,
  now = Date.now,
  sleep = ms => new Promise<void>(resolve => setTimeout(resolve, ms)),
}: {
  readonly config: InboxOtpConfig;
  readonly email: string;
  readonly requestedAtMs: number;
  readonly timeoutMs?: number;
  readonly pollIntervalMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}): Promise<InboxOtp> {
  const deadline = requestedAtMs + timeoutMs;
  const read = async (path: string) => {
    const remaining = deadline - now();
    if (remaining <= 0) throw new Error('Delivery timed out');
    const response = await fetchImpl(
      'https://api.resend.com/emails/receiving' + path,
      {
        headers: { Authorization: `Bearer ${config.token}` },
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.min(remaining, 15000)),
      }
    );
    if (response.status !== 200) throw new Error('Receiving API failed');
    const result = await response.json();
    if (now() >= deadline) throw new Error('Delivery timed out');
    return result;
  };
  while (now() < deadline) {
    // Never put a recipient in a URL. Only fetch a body for this exact fresh lease.
    const list: { data: Received[] } = await read('?limit=100');
    const candidates = list.data.filter(row => row.to?.includes(email));
    if (candidates.length) {
      const [row] = candidates;
      if (candidates.length !== 1 || !/^[-a-zA-Z0-9]+$/.test(row.id))
        throw new Error('Ambiguous delivery');
      const mail: Received = await read('/' + row.id);
      if (mail.id !== row.id) throw new Error('Mismatched receipt');
      return readBody(mail, email, requestedAtMs, now());
    }
    await sleep(Math.min(pollIntervalMs, Math.max(0, deadline - now())));
  }
  throw new Error('Delivery timed out');
}

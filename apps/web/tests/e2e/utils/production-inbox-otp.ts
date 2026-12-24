/**
 * Sign-in codes received by real email (JOV-17790). The canary mailbox Worker
 * (workers/canary-otp) holds one code per address for five minutes. This
 * reader never touches the database, so a code it returns was delivered.
 */
export interface InboxOtpConfig {
  readonly checkUrl: string;
  readonly token: string;
}

export interface InboxOtp {
  readonly otp: string;
  readonly deliveryMs: number;
}

export function resolveInboxOtpConfig(
  environment: Readonly<Record<string, string | undefined>>
): InboxOtpConfig {
  const checkUrl = environment.E2E_PROD_OTP_CHECK_URL?.trim();
  const token = environment.E2E_PROD_OTP_CHECK_TOKEN?.trim();
  if (!checkUrl || !token) {
    throw new Error('The canary inbox is not configured.');
  }
  const url = new URL(checkUrl);
  if (url.protocol !== 'https:' || url.pathname !== '/latest' || url.search) {
    throw new Error(
      'E2E_PROD_OTP_CHECK_URL must be an exact HTTPS /latest URL.'
    );
  }
  return { checkUrl, token };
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

// watcher: trigger=the canary Worker stores the mail and has no push channel to a CI runner
//   calls/day=80 worst case (3s over 120s, twice a day) cost=0: own Worker, free plan reads
//   stop=code received or 120s deadline breaker=any status but 200 or 404 fails the check at once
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
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    const response = await fetchImpl(config.checkUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, sinceMs: requestedAtMs }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 200) {
      const { otp, receivedAtMs } = (await response.json()) as {
        otp?: unknown;
        receivedAtMs?: unknown;
      };
      if (
        typeof otp !== 'string' ||
        !/^\d{6}$/u.test(otp) ||
        typeof receivedAtMs !== 'number' ||
        receivedAtMs < requestedAtMs
      ) {
        throw new Error('Canary inbox returned an invalid or stale code.');
      }
      return { otp, deliveryMs: receivedAtMs - requestedAtMs };
    }
    if (response.status !== 404) {
      throw new Error(`Canary inbox read failed: HTTP ${response.status}`);
    }
    await sleep(pollIntervalMs);
  }
  throw new Error(
    `No sign-in email reached the canary inbox within ${timeoutMs}ms.`
  );
}

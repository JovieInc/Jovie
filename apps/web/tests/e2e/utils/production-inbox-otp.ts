import { buildSyntheticPrincipalEmail } from '@/lib/synthetic/principals';

/**
 * Sign-in codes received by real email (JOV-17790). The canary mailbox Worker
 * (workers/canary-otp) holds one code per run address for five minutes. This
 * reader never touches the database, so a code it returns was delivered.
 */
export interface InboxOtpConfig {
  readonly mailboxBase: string;
  readonly checkUrl: string;
  readonly token: string;
}

export interface InboxOtp {
  readonly otp: string;
  readonly deliveryMs: number;
}

const REQUIRED_NAMES = [
  'E2E_PROD_SIGNUP_EMAIL_BASE',
  'E2E_PROD_OTP_CHECK_URL',
  'E2E_PROD_OTP_CHECK_TOKEN',
] as const;

export function resolveInboxOtpConfig(
  environment: Readonly<Record<string, string | undefined>>
):
  | { readonly config: InboxOtpConfig }
  | { readonly missing: readonly string[] } {
  const missing = REQUIRED_NAMES.filter(name => !environment[name]?.trim());
  if (missing.length > 0) return { missing };
  const [mailboxBase, checkUrl, token] = REQUIRED_NAMES.map(name =>
    String(environment[name]).trim()
  );
  const url = new URL(checkUrl);
  if (url.protocol !== 'https:' || url.pathname !== '/latest' || url.search) {
    throw new Error(
      'E2E_PROD_OTP_CHECK_URL must be an exact HTTPS /latest URL.'
    );
  }
  return { config: { mailboxBase, checkUrl, token } };
}

export function newInboxRunEmail(mailboxBase: string, runId: string): string {
  const run = runId.toLowerCase().replace(/[^a-z0-9]/gu, '');
  if (!/^[a-z0-9]{6,32}$/u.test(run)) {
    throw new Error('Run id cannot form a valid inbox canary address.');
  }
  return buildSyntheticPrincipalEmail(mailboxBase, 'canary', run);
}

// watcher: trigger=the canary Worker stores the mail and has no push channel to a CI runner
//   calls/day=40 worst case per certification run (3s over 120s) cost=0: own Worker, free plan reads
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
